/**
 * Martins Padaria v2.0 — Cloud Function de notificações push (de verdade).
 *
 * O que ela faz: quando um pedido muda de status no Firestore, ela lê
 * SOMENTE os aparelhos da MESMA padaria (mesmo uid) cuja função é a
 * destinatária, e envia um push para esses aparelhos pelo FCM.
 *
 * Mapeamento (documentado — preparo não notifica ninguém):
 *   novo    -> chapa      (a atendente criou o pedido, a chapa precisa saber)
 *   preparo -> ninguém    (a chapa já está com o pedido na mão)
 *   pronto  -> balcao + atendente (v3.1: o Pronto voltou a aparecer no quadro,
 *              mas vai sozinho ao balcão em 3 segundos; o Balcão já precisa
 *              saber quando fica pronto, e a Atendente também)
 *   balcao  -> balcao + atendente (o pedido chegou ao balcão para entregar)
 *   entregue -> ninguém   (o ciclo acabou)
 *
 * Separação entre padarias: o gatilho é lojas/{uid}/pedidos/{pedidoId} e
 * os tokens são lidos só em lojas/{uid}/dispositivos. Não existe coleção
 * global de pedidos nem de tokens. Uma padaria nunca recebe push de outra.
 *
 * Deploy (depois de instalar o Firebase CLI): firebase deploy --only functions
 * Veja LEIA-PRIMEIRO-v2.md, passo a passo, em pt-BR simples.
 */
const {onDocumentWritten} = require('firebase-functions/v2/firestore');
const admin = require('firebase-admin');

admin.initializeApp();

const DESTINO_POR_STATUS = {
  novo: ['chapa'],
  // v3.1: o Pronto voltou a aparecer no quadro e vai sozinho ao balcão
  // em 3 segundos — avisa o Balcão E a Atendente quando fica pronto.
  pronto: ['balcao', 'atendente'],
  balcao: ['balcao', 'atendente'],
  // preparo e entregue: sem notificação (ver comentário acima).
};

const TITULO_POR_STATUS = {
  novo: 'Novo pedido na chapa',
  pronto: 'Pedido pronto',
  balcao: 'Pedido no balcão',
};

exports.notificarMudancaDePedido = onDocumentWritten(
  'lojas/{uid}/pedidos/{pedidoId}',
  async (event) => {
    const uid = event.params.uid;
    const pedidoId = event.params.pedidoId;
    const antes = event.data.before.exists ? event.data.before.data() : null;
    const depois = event.data.after.exists ? event.data.after.data() : null;

    // Pedido apagado: nada a notificar.
    if (!depois) return null;

    const statusNovo = depois.st;
    const statusAntigo = antes ? antes.st : null;

    // Sem mudança de status (ex.: só mudou o pagamento): não notifica.
    if (statusNovo === statusAntigo) return null;

    const funcoesDestino = DESTINO_POR_STATUS[statusNovo];
    if (!funcoesDestino) return null;
    const funcaoDestino = funcoesDestino.join(', ');

    const numero = String(Number(depois.num) || 0).padStart(2, '0');
    const cliente = depois.cliente ? ' (' + depois.cliente + ')' : '';
    const titulo = TITULO_POR_STATUS[statusNovo] || 'Martins Padaria';
    const corpo =
      statusNovo === 'novo'
        ? 'Pedido ' + numero + cliente + ' chegou na chapa.'
        : statusNovo === 'pronto'
          ? 'Pedido ' + numero + cliente + ' está pronto. Vai ao balcão sozinho.'
          : 'Pedido ' + numero + cliente + ' está no balcão para entregar.';

    // Lê SÓ os aparelhos desta padaria (mesmo uid) com a função de destino.
    const snap = await admin
      .firestore()
      .collection('lojas')
      .doc(uid)
      .collection('dispositivos')
      .where('funcao', 'in', funcoesDestino)
      .get();

    if (snap.empty) {
      console.log('Sem aparelhos de ' + funcaoDestino + ' na loja ' + uid + ' para o pedido ' + numero);
      return null;
    }

    const tokens = snap.docs.map((d) => d.id);
    const message = {
      notification: {title: titulo, body: corpo},
      data: {
        pedidoId: pedidoId,
        numero: String(Number(depois.num) || 0),
        status: String(statusNovo),
        cliente: String(depois.cliente || ''),
      },
      tokens: tokens,
    };

    const resposta = await admin.messaging().sendEachForMulticast(message);
    console.log(
      'Pedido ' + numero + ' (' + statusNovo + ') -> ' + funcaoDestino +
      ': ' + resposta.successCount + ' enviado(s), ' + resposta.failureCount + ' falha(s).'
    );

    // Remove tokens inválidos (aparelho desinstalou o app ou o token expirou),
    // para não ficar tentando enviar para um aparelho que não existe mais.
    const remocoes = [];
    resposta.responses.forEach((r, i) => {
      if (!r.success && r.error) {
        const codigo = r.error.code || '';
        if (
          codigo === 'messaging/registration-token-not-registered' ||
          codigo === 'messaging/invalid-registration-token'
        ) {
          remocoes.push(
            admin.firestore().collection('lojas').doc(uid)
              .collection('dispositivos').doc(tokens[i]).delete()
          );
        }
      }
    });
    if (remocoes.length) await Promise.all(remocoes);
    return null;
  }
);

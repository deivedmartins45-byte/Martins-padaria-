/* Martins Padaria v2.0 — Service Worker do Firebase Cloud Messaging (FCM).
   Este arquivo TEM QUE ficar na raiz do site (junto com o index.html),
   porque o navegador só aceita o service worker de notificações na raiz.
   Ele só acorda quando chega um push com o app em segundo plano ou fechado.
   Não mexe em pedidos, não lê o Firestore e não muda o app. */

/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

/* Mesma configuração pública do index.html (projeto martins-padaria).
   Não é senha: é o endereço público do projeto, igual ao que já está no app. */
firebase.initializeApp({
  apiKey: 'AIzaSyA-Xs0gkBUpAdrVMAjjcIiGMGwqzUC8YY0',
  authDomain: 'martins-padaria.firebaseapp.com',
  projectId: 'martins-padaria',
  storageBucket: 'martins-padaria.firebasestorage.app',
  messagingSenderId: '694311956474',
  appId: '1:694311956474:web:95d1c20877e7846a26fe43'
});

const messaging = firebase.messaging();

/* Push recebido com o app fechado ou em segundo plano: mostra a notificação
   no celular, com o número do pedido que a Cloud Function enviou. */
messaging.onBackgroundMessage(function (payload) {
  const data = (payload && payload.data) || {};
  const n = (payload.notification || {});
  const numero = data.numero ? String(Number(data.numero)).padStart(2, '0') : '';
  const title = n.title || 'Martins Padaria';
  const body = n.body || (numero ? 'Pedido ' + numero + ' atualizado.' : 'Atualização de pedido.');
  const options = {
    body: body,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: 'pedido-' + (data.pedidoId || '') + '-' + (data.status || ''),
    data: {url: '/', pedidoId: data.pedidoId || '', status: data.status || ''}
  };
  return self.registration.showNotification(title, options);
});

/* Quando a pessoa toca na notificação, abre o app. */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({type: 'window', includeUncontrolled: true}).then(function (list) {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('/');
      return null;
    })
  );
});

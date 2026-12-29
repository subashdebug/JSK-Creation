// Firebase project config. These values are public by design; security comes from the Firestore rules.
// While projectId is still "YOUR_PROJECT_ID" the site runs on built-in sample data.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAZs3x50VgtPU3SH5Q9IIUSjzAgfpuoQ5k',
  authDomain: 'jsk-creation-f2efc.firebaseapp.com',
  projectId: 'jsk-creation-f2efc',
  storageBucket: 'jsk-creation-f2efc.firebasestorage.app',
  messagingSenderId: '86963305886',
  appId: '1:86963305886:web:b85ac7b80c5066705f6a8f',
  measurementId: 'G-7QF9JSHGCS'
};

export const WHATSAPP_NUMBER = '923052181963';   // international format, no +
export const CONTACT_EMAIL   = 'ranih8519@gmail.com';
export const SITE_URL        = '{SITE_URL}';
// Serverless endpoint (Cloudflare Worker or similar) that sends the order email.
// The secret stays on the server, never in this file.
export const ORDER_EMAIL_ENDPOINT = '{ORDER_EMAIL_ENDPOINT}';

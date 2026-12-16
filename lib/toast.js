'use client';

const emit = (type, message) => {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent('crm:toast', { detail: { type, message: String(message) } }));
};

export const toast = {
  success: (msg) => emit('success', msg),
  error: (msg) => emit('error', msg),
  info: (msg) => emit('info', msg),
};

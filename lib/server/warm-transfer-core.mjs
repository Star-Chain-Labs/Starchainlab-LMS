/**
 * Formats a <15s spoken + WhatsApp briefing for the escalation admin (configurable in Integrations).
 */
export function buildEscalationBrief({ lead = {}, need = '', budget = '', question = '', mood = 'neutral' }) {
  const name = lead.name || lead.phone || 'Client';
  const kind = lead.id ? 'Existing lead' : 'New prospect';
  const parts = [
    `Namaste, ${name} (${kind}, ${lead.phone || ''}) line par hain.`,
    need ? `Need: ${need}.` : '',
    budget ? `Budget: ${budget}.` : '',
    question ? `Question: ${question}.` : '',
    `Mood: ${mood}.`,
  ].filter(Boolean);
  return parts.join(' ');
}

/**
 * Mix-minus PCM bridge helper: forwards Leg A audio to Leg B and Leg B audio to Leg A
 * without feeding either leg's own audio back to itself.
 */
export function createMixMinusBridge({ sendToLegA, sendToLegB }) {
  let active = true;
  let droppedLeg = null;
  return {
    onAudioFromA(pcmBuf) {
      if (!active) return;
      sendToLegB(pcmBuf);
    },
    onAudioFromB(pcmBuf) {
      if (!active) return;
      sendToLegA(pcmBuf);
    },
    drop(leg) {
      active = false;
      droppedLeg = leg;
    },
    status: () => ({ active, droppedLeg }),
  };
}

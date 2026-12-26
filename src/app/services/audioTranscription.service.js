'use strict';

const AUDIO_MAX_BYTES = 25 * 1024 * 1024;
const MIME_EXTENSIONS = {
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'audio/mpga': 'mpga',
};

async function transcribeAudio({ buffer, mimeType }) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY must be configured for WhatsApp audio transcription.');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('WhatsApp audio media is empty or invalid.');
  }
  if (buffer.length > AUDIO_MAX_BYTES) {
    throw new Error('WhatsApp audio exceeds the 25 MB transcription limit.');
  }

  const normalizedMimeType = String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const extension = MIME_EXTENSIONS[normalizedMimeType];
  if (!extension) {
    throw new Error(`Unsupported WhatsApp audio MIME type: ${normalizedMimeType || 'unknown'}.`);
  }

  const model = process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL?.trim() || 'gpt-4o-mini-transcribe';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: normalizedMimeType }), `whatsapp-audio.${extension}`);
  form.append('model', model);

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) {
    let errorCode;
    try {
      errorCode = (await response.json())?.error?.code;
    } catch {
      errorCode = undefined;
    }
    throw new Error(
      `OpenAI audio transcription failed with HTTP ${response.status}${errorCode ? ` (${errorCode})` : ''}.`,
    );
  }

  const result = await response.json();
  if (typeof result?.text !== 'string') {
    throw new Error('OpenAI audio transcription returned no transcript.');
  }
  return { text: result.text.trim(), model };
}

module.exports = { transcribeAudio, AUDIO_MAX_BYTES };

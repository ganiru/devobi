// pages/api/openai/token.ts or similar
// Legacy Next-style handler kept for reference. The live path is the
// `/api/plumber/realtime-session` route in server.ts. This file types the
// request directly against OpenAI's REST endpoint so it needs no SDK.
import type { Request, Response } from 'express';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'OPENAI_API_KEY is not configured on the server.' });
  }

  try {
    const { model, voice, instructions, tools } = req.body ?? {};

    const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expires_after: 120, // Token expires in 120 seconds
        session: {
          model: model || 'gpt-realtime-2.1-mini',
          instructions: instructions,
          voice: voice || 'shimmer',
          turn_detection: { type: 'server_vad' },
          input_audio_transcription: { enabled: true, model: 'whisper-1' },
          tool_choice: 'auto',
          tools: tools || [],
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`OpenAI client secret request failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();

    return res.json({
      token: data.value,
      expiresAt: data.expires_at,
    });
  } catch (error) {
    console.error('Token generation error:', error);
    return res
      .status(500)
      .json({ error: error instanceof Error ? error.message : 'Token generation failed' });
  }
}

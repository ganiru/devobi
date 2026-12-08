// pages/api/openai/webrtc.ts
// Legacy Next-style handler kept for reference. Not mounted on the Express
// server; the browser talks to OpenAI over WebRTC directly.
import type { Request, Response } from 'express';

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { token, sdp } = req.body ?? {};

    // Forward SDP to OpenAI with the token
    const response = await fetch('https://api.openai.com/v1/realtime/webrtc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ sdp })
    });

    if (!response.ok) {
      throw new Error(`OpenAI WebRTC error: ${response.status}`);
    }

    const answer = await response.json();
    return res.json(answer);
  } catch (error) {
    console.error('WebRTC negotiation error:', error);
    return res
      .status(500)
      .json({ error: error instanceof Error ? error.message : 'WebRTC negotiation failed' });
  }
}

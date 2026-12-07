import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { validatePreflight } from '@/src/integrations/appsheet/preflight.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BYTES = 8192;

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

function authorize(req: NextRequest) {
  const expected = process.env.BITALIS_APPSHEET_PREFLIGHT_KEY;
  if (process.env.BITALIS_APPSHEET_PREFLIGHT_ENABLED !== 'true' || !expected || !/^[a-f0-9]{64}$/.test(expected)) {
    return reply({ ok: false, code: 'INTEGRATION_DISABLED' }, 503);
  }
  const header = req.headers.get('authorization') || '';
  const match = /^Bearer ([a-f0-9]{64})$/.exec(header);
  if (!match || !timingSafeEqual(Buffer.from(match[1], 'hex'), Buffer.from(expected, 'hex'))) {
    return reply({ ok: false, code: 'UNAUTHORIZED' }, 401);
  }
  return null;
}

export async function GET(req: NextRequest) {
  const denied = authorize(req);
  if (denied) return denied;
  return reply({ ok: true, protocolVersion: 1, mode: 'SYNTHETIC_DRY_RUN', writes: 0 });
}

export async function POST(req: NextRequest) {
  const denied = authorize(req);
  if (denied) return denied;
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply({ ok: false, code: 'UNSUPPORTED_MEDIA_TYPE' }, 415);
  }
  const declared = Number(req.headers.get('content-length') || '0');
  if (!Number.isFinite(declared) || declared < 0 || declared > MAX_BYTES) {
    return reply({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
  }
  const reader = req.body?.getReader();
  if (!reader) return reply({ ok: false, code: 'INVALID_BODY' }, 400);
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return reply({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
      }
      chunks.push(value);
    }
    const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    const result = validatePreflight(input);
    return reply(result, result.ok ? 200 : 400);
  } catch {
    return reply({ ok: false, code: 'INVALID_BODY' }, 400);
  } finally {
    reader.releaseLock();
  }
}

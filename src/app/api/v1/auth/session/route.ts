import { NextResponse } from 'next/server';
import { errorResponse } from '@/server/api';
import { getLocalActor } from '@/server/auth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    return NextResponse.json({ actor: getLocalActor(request) });
  } catch (error) {
    return errorResponse(error, 'Session unavailable');
  }
}

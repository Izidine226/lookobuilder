import { getProject } from '@/data/user/projects';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  
  if (!id) return NextResponse.json({ error: 'no id' });

  try {
    const detail = await getProject(id);
    return NextResponse.json({ detail });
  } catch (error: any) {
    return NextResponse.json({ error: error.message });
  }
}

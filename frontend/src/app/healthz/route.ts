// Sonde de santé du frontend (target group de l'ALB : /healthz, hors du chemin /api/*)
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ status: 'ok' });
}

import { Request, Response } from 'express';

export async function listCommunityRides(_req: Request, res: Response): Promise<void> {
  res.status(501).json({ error: 'Not implemented yet' });
}

export async function getCommunityRideById(_req: Request, res: Response): Promise<void> {
  res.status(501).json({ error: 'Not implemented yet' });
}
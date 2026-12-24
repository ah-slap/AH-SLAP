import { Request, Response } from 'express';

export async function respondToRide(_req: Request, res: Response): Promise<void> {
  res.status(501).json({ error: 'Not implemented yet' });
}

export async function cancelRideResponse(_req: Request, res: Response): Promise<void> {
  res.status(501).json({ error: 'Not implemented yet' });
}
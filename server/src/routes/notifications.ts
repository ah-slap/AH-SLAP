import { Router, Response, NextFunction } from "express";
import {pool} from '../db';
import {requireAuth, AuthRequest} from "../middleware/auth";
import {NotificationDto} from "../types/community";

//creates a new Express router instance to attach our notification endpoints onto
const router = Router();

//registers a GET route at '/', mounted at /api/notifications in index.ts and handles GET /api/notifications
router.get('/', requireAuth, 
            //the route handler
            async (req: AuthRequest, res:Response, next:NextFunction):Promise<void> => {
                try {
                    //confirming userId is a number
                    if(!req.userId) {
                        res.status(401).json({error: 'Authentication required.'});
                        return;
                    }
                    const result = await pool.query<NotificationDto>(
                        `SELECT
                        id, user_id AS "userId", membership_id AS "membershipId",
                        type, message, is_read AS "isRead", created_at AS "createdAt"
                        FROM notifications
                        WHERE user_id = $1
                        ORDER BY created_at DESC`, [req.userId]
                    );
                    res.status(200).json(result.rows);
                }
                catch(err) {
                    next(err);
                }
            }
        );

router.patch('/:id/read', requireAuth, 
            async (req:AuthRequest, res:Response, next:NextFunction):Promise<void> => {
                try {
                    if(!req.userId) {
                        res.status(401).json({error: 'Authentication required.'});
                        return;
                    }
                    
                    //extracts id from the URL and converts it to a number
                    const notificationId = Number(req.params.id);
                    if(!Number.isInteger(notificationId) || notificationId <= 0){
                        res.status(400).json({error: 'Invalid notification ID.'});
                        return;
                    }
                    //marks the notification as read and returns the updated row
                    const result = await pool.query<NotificationDto>(
                        `UPDATE notifications
                        SET is_read = TRUE
                        WHERE id = $1 AND user_id = $2
                        RETURNING id, user_id AS "userId", membership_id AS "membershipId",
                        type, message, is_read AS "isRead", created_at AS "createdAt"`, [notificationId, req.userId]
                    );
                    if(result.rows.length === 0){
                        res.status(404).json({error: 'Notification not found.'});
                        return;
                    }
                    res.status(200).json(result.rows[0]);
                }
                catch(err) {
                    next(err);
                }
            }
);
export default router;

import {Pool, PoolClient} from 'pg';
import { NotificationDto, NotificationType } from '../types/community';
export type DbClient = Pool | PoolClient;

export interface CreateNotificationInput {
    userId: number;
    membershipId?: number | null;
    type: NotificationType;
    message: string;
}

export async function createNotification(dbClient: DbClient, input: CreateNotificationInput): Promise<NotificationDto>{
    //pauses the function until PostgreSQL finishes inserting the row and sends back the result
    const res = await dbClient.query<NotificationDto>(
        `INSERT INTO notifications (user_id, membership_id, type, message)
        VALUES ($1, $2, $3, $4)
        RETURNING
        id, user_id AS "userId", membership_id AS "membershipId", type, message, is_read AS "isRead", created_at AS "createdAt"`,
        [input.userId, input.membershipId?? null, input.type, input.message]);
    //returns the created row
    return res.rows[0];
}
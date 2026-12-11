import {Response, NextFunction} from 'express';
import {pool} from '../db';
import {AuthRequest} from '../middleware/auth';
import {JoinRequestDto} from '../types/community';
import { parse } from 'path';

export async function getPendingJoinRequests(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try{
        //copies the array that requireCommunityAdmin middleware loaded from PostgreSQL onto req
        const adminCommunityIds = req.adminCommunityIds;
        //checks that the user is an admin of at least one community
        if(!adminCommunityIds || adminCommunityIds.length == 0) {
            res.status(403).json({error: 'Admin access required.'});
        }
        let targetCommunityIds: number[] = adminCommunityIds;
        //reads the optional '?communityId=...' query parameter from the URL
        const rawCommunityId = req.query.communityId;
        //checks that communityId was provided 
        if(rawCommunityId !== undefined && String(rawCommunityId).trim() !== '') {
            //converts the query string to a number
            const parseId = Number(rawCommunityId);
            if(!Number.isInteger(parseId) || parseId <= 0) {
                res.status(400).json({error: 'Invalid communityId query parameter.'});
                return;
            }
            //checks if parsedId is inside the admin's allowed list (block admin from one community from looking into another community)
            if(!adminCommunityIds.includes(parseId)) {
                res.status(403).json({error: 'You are not an admin of this community.'});
                return;
            }
            targetCommunityIds = [parseId];
        }
        //creates the parameter array for PostgreSQL
        const params: unknown[] = [targetCommunityIds];
        let whereClause = `cm.status = 'pending' AND cm.community_id = ANY ($1::int[])`;

        const rawSearch = typeof req.query.search == 'string' ? req.query.search.trim() : '';
        //only adds search filter if the user typed actual non-space characters
        if(rawSearch.lenght > 0) {
            params.push('%${rawSearch}');
            const searchParamIndex = params.length;
            //appends case sensitive clause accorss aplicant name, applicant email and community name
            whereClause += ` AND (u.full_name ILIKE $${searchParamIndex}
                            OR u.email ILIKE $${searchParamIndex}
                            OR c.name ILIKE $${searchParamIndex})`;
        }
        //chooses the needed columns and renames snake_case DB columns into camelCase JSON fields
        const result = await pool.query<JoinRequestDto>(`SELECT cm.id, cm.user_id AS "userId", u.full_name AS "fullName",
                                                        u.email, cm.community_id AS "communityId", c.name AS "communityName",
                                                        cm.status, cm.created_at AS "createdAt"
                                                        FROM community_memberships cm
                                                        JOIN users u ON u.id = cm.user_id
                                                        JOIN comunities c ON c.id = cm.user_id
                                                        WHERE ${whereClause}
                                                        ORDER BY cm.created_at DESC`, params);
        //sends status 200 - OK, with the array of the matching JoinRequestDto 
        res.status(200).json(result.rows);
    }
    catch(err) {
        next(err);
    }
}
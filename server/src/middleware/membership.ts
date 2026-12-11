import {Response, NextFunction} from 'express';
import {pool} from '../db'
import {AuthRequest} from './auth';

export async function requireApprovedMember(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
        if (!req.userId) {
            //if user id is missing sets the HTTP status to 401 (Unauthorized) and sends a json error object
            res.status(401).json({error: 'Authentication required.'});
            return;
        }
        //reads the community id from the url
        const communityId = Number(req.Params.id);
        //if the community id is not an integer or is <=0 then sets status to 400 (Bad request)
         if(!Number.isInteger(communityId) || communityId<=0) {
            res.status(400).json({error: 'Invalid Community ID.'});
            return;
        }
        //sends SQL query to PostgreSQL which checks if a community with communityId acutally exists
        const communityRes = await pool.query('SELECT id FROM communities WHERE id = $1', [communityId]);
        //if there are no rows - there's no community with communityId
        if(communityRes.rows.length == 0) {
            res.status(404).json({error: 'Community not found.'});
            return;
        }
        //sends SQL query to PostgreSQL to look for a row in communityRes in which the user is approved 
        const membershipRes = await pool.query(`SELECT id FROM community_memberships WHERE user_id = $1 
                                                AND status = 'approved'`, [req.userId, communityId]);
        //if 0 rows matched then the user is not an approved member
        if(membershipRes.rows.length == 0){
            res.status(403).json({error: 'Access denied. You must be an approved member of this community.'});
            return;
        }
        //the user passed all checks - next() passes control to the route handler
        next();
    }
    //if any errors occured - next() passes it to Express's built-in error handler
    catch(err) {
        next(err);
    }
}
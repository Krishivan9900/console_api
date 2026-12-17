'use strict';

const axios = require('axios');
const verifyUrl = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/api/auth/verify';
const normalize = value => String(value || '').trim().toLowerCase().replace(/[_ -]+/g, '');

// Use the same verified identities as Farmer Service's Super Admin routes.
function isSuperAdmin(user) {
    const type = normalize(user?.type);
    const role = normalize(user?.role);
    if (['branch', 'organization', 'employee', 'hr'].includes(type) ||
        ['employee', 'hr'].includes(normalize(user?.sessionContext))) return false;
    return ['super admin', 'superadmin'].includes(role) || type === 'superadmin' ||
        (type === 'admin' && role === 'admin');
}

async function requireMarketplaceAdmin(req, res, next) {
    const authorization = req.get('authorization');
    const deny = () => res.status(401).json({ success: false, message: 'Sign in to Super Admin to continue.' });
    if (!/^Bearer \S+$/i.test(authorization || '')) return deny();
    let data;
    try {
        ({ data } = await axios.get(verifyUrl, {
            headers: { Authorization: authorization }, timeout: 5000, maxRedirects: 0,
        }));
    } catch (error) {
        if ([401, 403].includes(error.response?.status)) return deny();
        return res.status(503).json({ success: false, message: 'Could not verify the Super Admin session.' });
    }
    if (data?.valid !== true) return deny();
    if (!isSuperAdmin(data.user)) {
        return res.status(403).json({ success: false, message: 'Super Admin access is required.' });
    }
    req.marketplaceAdmin = data.user;
    return next();
}

module.exports = { requireMarketplaceAdmin, isSuperAdmin };

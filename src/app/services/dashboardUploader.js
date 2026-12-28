"use strict";
const axios = require('axios');
const bcrypt = require('bcrypt');
const { randomBytes } = require('node:crypto');
const userData = require('../models/userData.model');
const { normalizeRegistrationPhoneNumber } = require('../../phone');

const CHECK_USER_URL = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/check-user';

function active(user) {
    return !user.isDeleted && !user.deleted_at && user.isActive !== false &&
        (!user.status || String(user.status).trim().toLowerCase() === 'active');
}

// VLEs need explicit dashboard activation. A self-selected role or an
// FPO spreadsheet entry alone must never confer upload access.
function uploaderRole(user) {
    if (!user?.user_id || !active(user)) return null;
    const role = String(user.role).trim().toLowerCase();
    if (role === 'fpo') return 'fpo';
    if (role !== 'vle' || user.isActive !== true) return null;
    if ([user.partnerRole, user.partner_mode].some(value => /^dc$/i.test(String(value).trim()))) return null;
    return 'vle';
}



async function findDashboardUploader(sender) {
    const phone = normalizeRegistrationPhoneNumber(sender);
    if (!/^[6-9]\d{9}$/.test(phone)) return null;

    try {
        const localRecords = await userData.findActiveByMobileNumber(phone);
        const localUser = localRecords
            .map(candidate => ({ candidate, role: uploaderRole(candidate) }))
            .find(({ role }) => role === 'fpo')
            || localRecords
                .map(candidate => ({ candidate, role: uploaderRole(candidate) }))
                .find(({ role }) => role === 'vle');
        if (localUser) {
            const { candidate, role } = localUser;
            console.info('[Dashboard role lookup] Resolved role:', role);
            return {
                role,
                phone,
                user_id: candidate.user_id,
                id: candidate.id || candidate.user_id,
            };
        }
    } catch (error) {
        console.warn('[Dashboard role lookup] Local user_data lookup unavailable:', error.message);
    }

    const key = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
    if (!key) throw new Error('Dashboard lookup is not configured');
    const { data } = await axios.post(CHECK_USER_URL, { mobile_number: phone }, {
        timeout: 6000, headers: { 'X-Internal-Api-Key': key },
    });
    const payload = data?.success === true ? data?.data : null;
    let candidates = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.userData)
            ? payload.userData
            : payload
                ? [payload]
                : [];
    if (candidates.length === 0) {
        candidates = await userData.findActiveByMobileNumber(phone);
    }
    const matching = candidates.filter(user =>
        normalizeRegistrationPhoneNumber(user?.mobile_number) === phone
    );
    const user = matching
        .map(candidate => ({ candidate, role: uploaderRole(candidate) }))
        .find(({ role }) => role === 'fpo')
        || matching
            .map(candidate => ({ candidate, role: uploaderRole(candidate) }))
            .find(({ role }) => role === 'vle');
    const role = user?.role || null;
    const resolvedUser = user?.candidate || null;
    console.info('[Dashboard role lookup] Resolved role:', role || 'none');
    if (!role || !resolvedUser) return null;
    return {
        role,
        phone,
        user_id: resolvedUser.user_id,
        id: resolvedUser.id || resolvedUser.user_id,
    };
}

// A farmer's parent_user_id is used to route orders to an FPO. Only FPOs
// need a local parent record. Never create a password login for a VLE.
async function resolveParent(uploader, companyId) {
    const records = await userData.findByMobileNumber(uploader.phone);
    const local = records.find(record =>
        record.user_id === uploader.user_id ||
        record.id === uploader.id
    ) || null;
    if (local && (!active(local) || local.user_id !== uploader.user_id ||
        (local.company_id && local.company_id !== companyId))) return null;
    if (uploader.role === 'vle') return uploader;
    if (local) return local.role === 'fpo' ? local : null;
    const parent = await userData.create({
        company_id: companyId, mobile_number: uploader.phone, name: 'FPO ' + uploader.id, dashboard_linked: true,
        user_id: uploader.user_id, role: 'fpo', role_type: 'fpo', role_id: uploader.id,
        password: await bcrypt.hash(randomBytes(32).toString('hex'), 10), status: 'active',
    });
    return { id: parent.id, role: 'fpo', phone: uploader.phone, user_id: parent.user_id };
}

module.exports = { findDashboardUploader, resolveParent };

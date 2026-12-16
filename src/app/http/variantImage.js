'use strict';

const { timingSafeEqual, randomUUID, createHash } = require('node:crypto');
const { getDownloadURL } = require('firebase-admin/storage');
const jpeg = require('jpeg-js');

function normalizeImage(input) {
    const prefix = 'data:image/jpeg;base64,';
    if (typeof input !== 'string' || !input.startsWith(prefix) || input.length > 850000) return null;
    const bytes = Buffer.from(input.slice(prefix.length), 'base64');
    if (!bytes.length || bytes.length > 600 * 1024 || bytes.toString('base64') !== input.slice(prefix.length)) return null;
    try {
        const { data, width, height } = jpeg.decode(bytes, {
            maxResolutionInMP: 2.2, maxMemoryUsageInMB: 96, tolerantDecoding: false,
        });
        if (width > 1440 || height > 1440) return null;
        // Retain only decoded pixels. EXIF (including location) never reaches the public product photo.
        return jpeg.encode({ data, width, height }, 92).data;
    } catch {
        return null;
    }
}

async function storeImage(bucket, id, image, urlFor = getDownloadURL) {
    const digest = createHash('sha256').update(image).digest('hex');
    const file = bucket.file('products/variants/' + id + '/' + digest + '.jpg');
    try {
        await file.save(image, {
            resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
            metadata: {
                contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000,immutable',
                metadata: { firebaseStorageDownloadTokens: randomUUID() },
            },
        });
    } catch (error) {
        // An identical retry can reuse the existing immutable object and its download token.
        if (Number(error.code) !== 412) throw error;
    }
    return urlFor(file);
}

// Only Farmer Service may call this route, after verifying variant edit permission.
async function uploadVariantImage(req, res) {
    const expected = Buffer.from(process.env.KRISHIVAN_INTERNAL_API_KEY?.trim() || '');
    const key = Buffer.from(req.get('X-Internal-Api-Key') || '');
    if (!expected.length || expected.length !== key.length || !timingSafeEqual(expected, key)) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    const id = req.params.variantId;
    if (!/^[a-f0-9]{24}$/.test(id)) return res.status(400).json({ success: false, message: 'Invalid variant.' });
    const image = normalizeImage(req.body?.image);
    if (!image) return res.status(400).json({ success: false, message: 'Choose a valid product photo.' });
    try {
        const { bucket } = require('../../../library/surefy/src/config/firebase.config.js');
        const url = await storeImage(bucket, id, image);
        return res.status(200).json({ success: true, url });
    } catch (error) {
        console.error('Variant photo upload failed', { code: error.code });
        return res.status(502).json({ success: false, message: 'Firebase could not save the product photo.' });
    }
}

module.exports = { uploadVariantImage, normalizeImage, storeImage };

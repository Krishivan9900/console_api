"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const XLSX = __importStar(require("xlsx"));
const fs = __importStar(require("fs"));
class XLSXParserService {
    /**
     * Parse XLSX file and extract contacts
     * @param filePath Path to XLSX file
     * @param phoneColumn Name of column containing phone numbers (default: 'phone' or 'phone_number')
     * @param nameColumn Name of column containing names (optional)
     * @param emailColumn Name of column containing emails (optional)
     */
    async parseContactsFromFile(filePath, phoneColumn, nameColumn, emailColumn, countryCodeColumn) {
        try {
            // Read file
            const workbook = XLSX.readFile(filePath);
            const sheetName = workbook.SheetNames[0]; // Use first sheet
            const worksheet = workbook.Sheets[sheetName];
            // Convert to JSON
            const rawData = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
            if (rawData.length === 0) {
                throw new Error('XLSX file is empty');
            }
            // Get headers
            const headers = Object.keys(rawData[0]);
            // Auto-detect phone column if not provided
            if (!phoneColumn) {
                phoneColumn = this.detectPhoneColumn(headers) || undefined;
                console.log("PhoneColumn", phoneColumn);
            }
            if (!phoneColumn) {
                throw new Error('Could not detect phone number column. Please specify phoneColumn parameter.');
            }
            const contacts = [];
            const errors = [];
            let validCount = 0;
            let invalidCount = 0;
            // Process each row
            rawData.forEach((row, index) => {
                try {
                    const phoneNumber = this.normalizePhoneNumber(row[phoneColumn]);
                    if (!phoneNumber) {
                        invalidCount++;
                        errors.push({ row: index + 2, error: 'Missing or invalid phone number' });
                        return;
                    }
                    // Validate phone number format
                    if (!this.isValidPhoneNumber(phoneNumber)) {
                        invalidCount++;
                        errors.push({ row: index + 2, error: `Invalid phone format: ${phoneNumber}` });
                        return;
                    }
                    // Build contact object
                    const contact = {
                        phone_number: phoneNumber,
                        attributes: {},
                    };
                    // Extract name if column specified
                    if (nameColumn && row[nameColumn]) {
                        contact.name = String(row[nameColumn]).trim();
                    }
                    // Extract email if column specified
                    if (emailColumn && row[emailColumn]) {
                        contact.email = String(row[emailColumn]).trim();
                    }
                    // Store all other columns as attributes
                    headers.forEach((header) => {
                        if (header !== phoneColumn && header !== nameColumn && header !== emailColumn) {
                            const value = row[header];
                            if (value !== null && value !== undefined && value !== '') {
                                contact.attributes[header] = value;
                            }
                        }
                    });
                    contacts.push(contact);
                    validCount++;
                }
                catch (error) {
                    invalidCount++;
                    errors.push({ row: index + 2, error: error.message });
                }
            });
            return {
                headers,
                contacts,
                valid: validCount,
                invalid: invalidCount,
                errors,
            };
        }
        catch (error) {
            throw new Error(`Failed to parse XLSX file: ${error.message}`);
        }
    }
    /**
     * Remove rows whose phone number already appeared earlier in the sheet.
     * Numbers are compared on their last 10 digits, so "+91 98765 43210",
     * "919876543210" and "09876543210" count as the same farmer.
     * Rows without a phone number are kept as-is.
     */
    removeDuplicatePhoneRows(fileBuffer, bookType = 'xlsx') {
        const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = sheetName ? workbook.Sheets[sheetName] : undefined;
        if (!worksheet)
            return { buffer: fileBuffer, total: 0, removed: 0 };
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: false });
        if (rows.length < 2)
            return { buffer: fileBuffer, total: Math.max(rows.length - 1, 0), removed: 0 };
        const [headerRow, ...dataRows] = rows;
        const phoneColumn = this.detectPhoneColumn(headerRow.map((h) => String(h)));
        if (!phoneColumn)
            return { buffer: fileBuffer, total: dataRows.length, removed: 0 };
        const phoneIndex = headerRow.findIndex((h) => String(h) === phoneColumn);
        const seen = new Set();
        const uniqueRows = dataRows.filter((row) => {
            const digits = String(row[phoneIndex] ?? '').replace(/\D/g, '');
            if (!digits)
                return true;
            const key = digits.slice(-10);
            if (seen.has(key))
                return false;
            seen.add(key);
            return true;
        });
        const removed = dataRows.length - uniqueRows.length;
        if (removed === 0)
            return { buffer: fileBuffer, total: dataRows.length, removed };
        workbook.Sheets[sheetName] = XLSX.utils.aoa_to_sheet([headerRow, ...uniqueRows]);
        const buffer = XLSX.write(workbook, { type: 'buffer', bookType });
        return { buffer, total: dataRows.length, removed };
    }
    /**
     * Detect phone number column from headers
     */
    detectPhoneColumn(headers) {
        const phonePatterns = [
            'phone',
            'phone_number',
            'phonenumber',
            'mobile',
            'mobile_number',
            'contact',
            'contact_number',
            'whatsapp',
            'whatsapp_number',
            'Mobilenumber',
            'number',
            'cell',
            'telephone',
        ];
        for (const header of headers) {
            const lowerHeader = header.toLowerCase().replace(/[\s_-]/g, '');
            for (const pattern of phonePatterns) {
                if (lowerHeader.includes(pattern.replace(/[\s_-]/g, ''))) {
                    return header;
                }
            }
        }
        return null;
    }
    /**
     * Normalize phone number to international format
     * Removes spaces, dashes, parentheses, and ensures it starts with +
     */
    normalizePhoneNumber(phone) {
        if (!phone)
            return null;
        // Convert to string and remove all non-numeric characters except +
        let normalized = String(phone)
            .trim()
            .replace(/[\s\-\(\)\.]/g, '');
        // Remove leading zeros
        normalized = normalized.replace(/^0+/, '');
        // Add + if not present
        if (!normalized.startsWith('+')) {
            normalized = '+' + normalized;
        }
        return normalized || null;
    }
    /**
     * Validate phone number format
     * Must be international format (+[country_code][number])
     * Length should be between 10-15 digits
     */
    isValidPhoneNumber(phone) {
        if (!phone)
            return false;
        // Must start with +
        if (!phone.startsWith('+'))
            return false;
        // Remove + and check if remaining is all digits
        const digits = phone.substring(1);
        if (!/^\d+$/.test(digits))
            return false;
        // Check length (10-15 digits after +)
        if (digits.length < 10 || digits.length > 15)
            return false;
        return true;
    }
    /**
     * Get preview of XLSX file (first N rows)
     */
    async getFilePreview(filePath, rows = 5) {
        try {
            console.log(`Generating preview for file: ${filePath}`);
            const workbook = XLSX.readFile(filePath);
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            const rawData = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
            console.log(`Total rows in file: ${rawData.length}`);
            return {
                headers: rawData.length > 0 ? Object.keys(rawData[0]) : [],
                preview: rawData.slice(0, rows),
                total_rows: rawData.length,
                detected_phone_column: rawData.length > 0 ? this.detectPhoneColumn(Object.keys(rawData[0])) : null,
            };
        }
        catch (error) {
            throw new Error(`Failed to preview XLSX file: ${error.message}`);
        }
    }
    /**
     * Validate XLSX file structure
     */
    async validateFile(filePath) {
        const errors = [];
        try {
            if (!fs.existsSync(filePath)) {
                errors.push('File does not exist');
                return { valid: false, errors };
            }
            const workbook = XLSX.readFile(filePath);
            if (workbook.SheetNames.length === 0) {
                errors.push('No sheets found in XLSX file');
                return { valid: false, errors };
            }
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            const rawData = XLSX.utils.sheet_to_json(worksheet);
            if (rawData.length === 0) {
                errors.push('XLSX file is empty');
                return { valid: false, errors };
            }
            const headers = Object.keys(rawData[0]);
            const phoneColumn = this.detectPhoneColumn(headers);
            if (!phoneColumn) {
                errors.push('Could not detect phone number column. Please include a column named "phone", "phone_number", "mobile", or similar.');
            }
            return {
                valid: errors.length === 0,
                errors,
            };
        }
        catch (error) {
            errors.push(`Invalid XLSX file: ${error.message}`);
            return { valid: false, errors };
        }
    }
}
exports.default = new XLSXParserService();

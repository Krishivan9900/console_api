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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.FPO_IMPORT_FORMAT_CODE = exports.FPO_LEAD_IMPORT_ROLES = exports.FPO_LEAD_IMPORT_COLUMNS = void 0;
exports.parseFpoLeadImport = parseFpoLeadImport;
const XLSX = __importStar(require("xlsx"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
exports.FPO_LEAD_IMPORT_COLUMNS = [
    'name', 'phone', 'role', 'village', 'state', 'district',
];
exports.FPO_LEAD_IMPORT_ROLES = [
    'farmer', 'trader', 'fpo', 'vle', 'agricultural_transport_service',
    'micro_entrepreneur', 'agricultural_machinery_service_provider',
    'agricultural_input_supplier', 'livestock_farmer',
];
exports.FPO_IMPORT_FORMAT_CODE = 'FPO_IMPORT_FORMAT';
function invalidFormat(reason, details = {}) {
    return new HTTP400Error_1.default({
        message: `Please upload the Excel file in the sample format. ${reason} Download the sample file, keep its column headings, and upload it again.`,
        details: { code: exports.FPO_IMPORT_FORMAT_CODE, ...details },
    });
}
function normalizeHeader(value) {
    return String(value ?? '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}
/** Reject the entire file before queueing or registering any contacts. */
function parseFpoLeadImport(file) {
    let workbook;
    try {
        const options = { cellText: true, cellDates: true };
        workbook = Buffer.isBuffer(file) ? XLSX.read(file, { ...options, type: 'buffer' }) : XLSX.readFile(file, options);
    }
    catch {
        throw invalidFormat('The file could not be read as an Excel or CSV spreadsheet.');
    }
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet)
        throw invalidFormat('The file does not contain a worksheet.');
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: true });
    const headers = [...(grid[0] || [])];
    // Ignore formatting-only trailing cells, but never unnamed columns with data.
    while (headers.length && !normalizeHeader(headers[headers.length - 1]) &&
        grid.every(row => !String(row[headers.length - 1] ?? '').trim()))
        headers.pop();
    const expected = new Map(exports.FPO_LEAD_IMPORT_COLUMNS.map(column => [normalizeHeader(column), column]));
    const normalized = headers.map(normalizeHeader);
    const missing = exports.FPO_LEAD_IMPORT_COLUMNS.filter(column => !normalized.includes(normalizeHeader(column)));
    const unexpected = headers.filter((header, index) => !expected.has(normalized[index])).map(header => String(header || '(blank column)'));
    const duplicates = [...new Set(normalized.filter((header, index) => normalized.indexOf(header) !== index))]
        .map(header => expected.get(header) || header || '(blank column)');
    if (missing.length || unexpected.length || duplicates.length) {
        const list = (columns) => columns.slice(0, 8).map(column => column.slice(0, 48)).join(', ') +
            (columns.length > 8 ? `, and ${columns.length - 8} more` : '');
        const issues = [
            missing.length ? `Missing columns: ${missing.join(', ')}.` : '',
            unexpected.length ? `Unexpected columns: ${list(unexpected)}.` : '',
            duplicates.length ? `Duplicate columns: ${list(duplicates)}.` : '',
        ].filter(Boolean).join(' ');
        throw invalidFormat(issues, { missing_columns: missing, unexpected_columns: unexpected, duplicate_columns: duplicates });
    }
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
    if (!rows.length)
        throw invalidFormat('The file does not contain any lead rows.');
    return { rows };
}

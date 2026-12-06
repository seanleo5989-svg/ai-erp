(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LeadsCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATUSES = ['New', 'Contacted', 'Replied', 'Won', 'Lost', 'Duplicate'];
  const SOURCES = ['Form', 'App', 'Manual', 'Import'];
  const STATUS_LABELS_HE = {
    New: 'חדש',
    Contacted: 'נוצר קשר',
    Replied: 'ענה',
    Won: 'נסגר בהצלחה',
    Lost: 'לא רלוונטי',
    Duplicate: 'כפול',
  };

  function text(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function collapseWhitespace(value) {
    return text(value).trim().replace(/\s+/gu, ' ');
  }

  function normalizePhone(value) {
    const original = text(value);
    const trimmed = original.trim();
    if (!trimmed) return '';

    // מפרידים מותרים מוסרים רק אם כל הקלט נראה כמספר טלפון.
    if (!/^\+?[\d\s().-]+$/u.test(trimmed)) return original;
    const compact = trimmed.replace(/[\s().-]/gu, '');
    let local;
    if (/^\+972\d+$/u.test(compact)) local = `0${compact.slice(4)}`;
    else if (/^972\d+$/u.test(compact)) local = `0${compact.slice(3)}`;
    else if (/^0\d+$/u.test(compact)) local = compact;
    else return original;

    const isMobileOrNational = /^0(?:5|7)\d{8}$/u.test(local);
    const isLandline = /^0[23489]\d{7}$/u.test(local);
    return isMobileOrNational || isLandline ? `+972${local.slice(1)}` : original;
  }

  function normalizeLead(input) {
    const source = input && typeof input === 'object' ? input : {};
    const status = text(source.Status).trim();
    const leadSource = text(source.Source).trim();
    return {
      ...source,
      Name: collapseWhitespace(source.Name),
      Email: text(source.Email).replace(/\s+/gu, '').toLowerCase(),
      Company: collapseWhitespace(source.Company),
      Phone: normalizePhone(source.Phone),
      Status: status || 'New',
      Source: leadSource || 'App',
      Interest: text(source.Interest).trim(),
    };
  }

  function validEmail(email) {
    if (!email || /\s/u.test(email)) return false;
    const parts = email.split('@');
    if (parts.length !== 2) return false;
    const [local, domain] = parts;
    if (!local || !domain || local.startsWith('.') || local.endsWith('.')) return false;
    if (local.includes('..') || domain.startsWith('.') || domain.endsWith('.')) return false;
    if (!domain.includes('.') || domain.includes('..')) return false;
    return domain.split('.').every((label) => (
      label.length > 0
      && !label.startsWith('-')
      && !label.endsWith('-')
      && /^[a-z0-9-]+$/iu.test(label)
    ));
  }

  function validateLead(lead) {
    const value = lead && typeof lead === 'object' ? lead : {};
    const errors = {};
    const name = text(value.Name);
    const email = text(value.Email);
    const company = text(value.Company);
    const interest = text(value.Interest);

    if (!name) errors.Name = 'השם הוא שדה חובה. כתוב שם מלא';
    else if (Array.from(name).length < 2) errors.Name = 'השם קצר מדי. כתוב לפחות 2 תווים';
    else if (Array.from(name).length > 80) errors.Name = 'השם ארוך מדי. כתוב עד 80 תווים';

    if (!email) errors.Email = 'כתובת המייל היא שדה חובה. כתוב כתובת כמו name@example.com';
    else if (!validEmail(email)) {
      errors.Email = 'כתובת המייל לא תקינה. בדוק שיש בה @ ונקודה, למשל name@example.com';
    }

    if (Array.from(company).length > 120) {
      errors.Company = 'שם החברה ארוך מדי. כתוב עד 120 תווים';
    }
    if (value.Phone && !/^\+972(?:[57]\d{8}|[23489]\d{7})$/u.test(text(value.Phone))) {
      errors.Phone = 'מספר הטלפון לא תקין. כתוב מספר ישראלי, למשל 050-123-4567';
    }
    if (!STATUSES.includes(value.Status)) {
      errors.Status = 'הסטטוס לא מוכר. בחר סטטוס מהרשימה';
    }
    if (!SOURCES.includes(value.Source)) {
      errors.Source = 'מקור הליד לא מוכר. בחר מקור מהרשימה';
    }
    if (Array.from(interest).length > 300) {
      errors.Interest = 'תחום העניין ארוך מדי. כתוב עד 300 תווים';
    }
    return { ok: Object.keys(errors).length === 0, errors };
  }

  function normalizedEmail(value) {
    return text(value).replace(/\s+/gu, '').toLowerCase();
  }

  function findDuplicate(leads, lead) {
    const wanted = normalizedEmail(lead && lead.Email);
    if (!wanted) return null;
    return (Array.isArray(leads) ? leads : []).find(
      (existing) => normalizedEmail(existing && existing.Email) === wanted,
    ) || null;
  }

  function searchable(value) {
    return collapseWhitespace(value)
      .normalize('NFD')
      .replace(/[\u0591-\u05C7]/gu, '')
      .toLocaleLowerCase();
  }

  function searchLeads(leads, filters) {
    const options = filters || {};
    const query = searchable(options.q);
    const status = text(options.status).trim();
    return (Array.isArray(leads) ? leads : []).filter((lead) => {
      if (status && (!lead || lead.Status !== status)) return false;
      if (!query) return true;
      return ['Name', 'Email', 'Company'].some(
        (field) => searchable(lead && lead[field]).includes(query),
      );
    });
  }

  function compareValues(left, right) {
    if (left === right) return 0;
    if (left === null || left === undefined || left === '') return -1;
    if (right === null || right === undefined || right === '') return 1;
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    return String(left).localeCompare(String(right), 'he', {
      numeric: true,
      sensitivity: 'base',
    });
  }

  function sortLeads(leads, options) {
    const settings = options || {};
    const by = settings.by || 'Created';
    const direction = settings.dir === 'asc' ? 1 : -1;
    return (Array.isArray(leads) ? leads : [])
      .map((lead, index) => ({ lead, index }))
      .sort((left, right) => {
        const compared = compareValues(left.lead && left.lead[by], right.lead && right.lead[by]);
        return compared === 0 ? left.index - right.index : compared * direction;
      })
      .map(({ lead }) => lead);
  }

  function countByStatus(leads) {
    const counts = Object.fromEntries(STATUSES.map((status) => [status, 0]));
    (Array.isArray(leads) ? leads : []).forEach((lead) => {
      if (lead && Object.prototype.hasOwnProperty.call(counts, lead.Status)) {
        counts[lead.Status] += 1;
      }
    });
    return counts;
  }

  function demoLeads() {
    const rows = [
      ['demo-lead-1', 'נועה לביא', 'noa.lavi@example.com', 'אופק דיגיטלי', 'New', 'מחשבים ניידים'],
      ['demo-lead-2', 'איתי גפן', 'itay.gefen@example.com', 'פסגה פתרונות', 'Contacted', 'מסכים'],
      ['demo-lead-3', 'רוני שקד', 'roni.shaked@example.com', '', 'Replied', 'ציוד היקפי'],
      ['demo-lead-4', 'מיה ברק', 'maya.barak@example.com', 'שביל מערכות', 'Won', 'תחנות עבודה'],
      ['demo-lead-5', 'עומר נבו', 'omer.nevo@example.com', '', 'Lost', 'טאבלטים'],
      ['demo-lead-6', 'גלי רז', 'gali.raz@example.com', 'ניצוץ טכנולוגיות', 'Duplicate', 'אוזניות'],
    ];
    return rows.map(([id, Name, Email, Company, Status, Interest]) => ({
      id,
      Name,
      Email,
      Company,
      Status,
      Phone: '',
      Source: 'App',
      Interest,
      Demo: true,
    }));
  }

  return {
    STATUSES,
    SOURCES,
    STATUS_LABELS_HE,
    normalizeLead,
    normalizePhone,
    validateLead,
    findDuplicate,
    searchLeads,
    sortLeads,
    countByStatus,
    demoLeads,
  };
});

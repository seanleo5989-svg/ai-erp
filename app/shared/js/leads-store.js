(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LeadsStore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const DEFAULT_KEY = 'aierp-demo-leads-v1';
  const STORAGE_MESSAGE = 'השמירה נכשלה. בדוק שיש מקום פנוי באחסון ונסה שוב';

  function memoryStorage() {
    const values = new Map();
    return {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem(key, value) { values.set(key, String(value)); },
      removeItem(key) { values.delete(key); },
    };
  }

  function browserStorage() {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        return globalThis.localStorage;
      }
    } catch (_error) {
      // דפדפנים עשויים לחסום localStorage במצב פרטיות.
    }
    return memoryStorage();
  }

  function fallbackId() {
    const random = Math.random().toString(36).slice(2, 10);
    return `lead-${Date.now()}-${random}`;
  }

  function defaultId() {
    try {
      if (typeof globalThis !== 'undefined'
          && globalThis.crypto
          && typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
      }
    } catch (_error) {
      // מזהה מקומי מספיק למאגר ההדגמה אם crypto אינו זמין.
    }
    return fallbackId();
  }

  function cloneLead(lead) {
    return lead && typeof lead === 'object' ? { ...lead } : lead;
  }

  function createLeadsStore(options) {
    const settings = options || {};
    const core = settings.core || (
      typeof globalThis !== 'undefined' ? globalThis.LeadsCore : undefined
    );
    if (!core || typeof core.normalizeLead !== 'function' || typeof core.validateLead !== 'function') {
      throw new Error('LeadsCore is required');
    }

    const storage = settings.storage || browserStorage();
    const now = settings.now || (() => new Date());
    const newId = settings.newId || defaultId;
    const key = settings.key || DEFAULT_KEY;
    const requests = new Map();

    function read() {
      let raw;
      try {
        raw = storage.getItem(key);
      } catch (_error) {
        return { ok: false, warning: 'corrupt', leads: [] };
      }
      if (raw === null || raw === undefined || raw === '') {
        return { ok: true, warning: null, leads: [] };
      }

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_error) {
        return { ok: false, warning: 'corrupt', leads: [] };
      }
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== SCHEMA_VERSION) {
        const warning = parsed && typeof parsed === 'object' && 'schemaVersion' in parsed
          ? 'version'
          : 'corrupt';
        return { ok: false, warning, leads: [] };
      }
      if (!Array.isArray(parsed.leads)) {
        return { ok: false, warning: 'corrupt', leads: [] };
      }
      return { ok: true, warning: null, leads: parsed.leads.map(cloneLead) };
    }

    function persist(leads) {
      try {
        storage.setItem(key, JSON.stringify({ schemaVersion: SCHEMA_VERSION, leads }));
        return true;
      } catch (_error) {
        return false;
      }
    }

    function storageError() {
      return { ok: false, error: 'storage', message: STORAGE_MESSAGE };
    }

    async function list() {
      const state = read();
      return { leads: state.leads.map(cloneLead), warning: state.warning };
    }

    async function create(input, createOptions) {
      const requestId = createOptions && createOptions.requestId;
      const hasRequestId = requestId !== null && requestId !== undefined;
      if (hasRequestId && requests.has(requestId)) {
        return { ok: true, lead: cloneLead(requests.get(requestId)) };
      }

      const normalized = core.normalizeLead(input);
      const validation = core.validateLead(normalized);
      if (!validation.ok) return { ok: false, errors: validation.errors };

      const state = read();
      if (!state.ok) return storageError();
      const duplicate = core.findDuplicate(state.leads, normalized);
      if (duplicate) {
        return {
          ok: false,
          duplicateOf: cloneLead(duplicate),
          errors: { Email: 'ליד עם המייל הזה כבר קיים. אפשר לעדכן את הליד הקיים' },
        };
      }

      const lead = {
        Name: normalized.Name,
        Email: normalized.Email,
        Company: normalized.Company,
        Phone: normalized.Phone,
        Status: normalized.Status,
        Source: normalized.Source,
        Interest: normalized.Interest,
        id: newId(),
        Created: now().toISOString(),
        Demo: true,
      };
      const next = [...state.leads, lead];
      if (!persist(next)) return storageError();
      if (hasRequestId) requests.set(requestId, cloneLead(lead));
      return { ok: true, lead: cloneLead(lead) };
    }

    async function update(id, patch) {
      const state = read();
      if (!state.ok) return storageError();
      const index = state.leads.findIndex((lead) => lead && lead.id === id);
      if (index === -1) {
        return { ok: false, errors: { id: 'הליד לא נמצא. רענן את הרשימה ונסה שוב' } };
      }

      const changes = {};
      const supplied = patch && typeof patch === 'object' ? patch : {};
      ['Status', 'Phone', 'Interest', 'Company'].forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(supplied, field)) changes[field] = supplied[field];
      });
      const updated = core.normalizeLead({ ...state.leads[index], ...changes });
      const validation = core.validateLead(updated);
      if (!validation.ok) return { ok: false, errors: validation.errors };

      const next = state.leads.map((lead, leadIndex) => (
        leadIndex === index ? updated : lead
      ));
      if (!persist(next)) return storageError();
      return { ok: true, lead: cloneLead(updated) };
    }

    /* ייבוא מקובץ גיבוי (מסך "ייצוא וייבוא" במערכת הצוות): מחליף את כל הלידים, אחרי בדיקה של כל ליד.
       ליד לא תקין או מזהה כפול = שום דבר לא משתנה */
    async function replaceAll(input) {
      const invalid = (message) => ({ ok: false, error: 'invalid', message });
      if (!Array.isArray(input) || input.length > 5000) return invalid('רשימת הלידים בקובץ לא תקינה');
      const seen = new Set();
      const out = [];
      for (const raw of input) {
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) {
          return invalid('בקובץ יש ליד בלי מזהה, או מזהה שחוזר פעמיים');
        }
        const normalized = core.normalizeLead(raw);
        const validation = core.validateLead(normalized);
        if (!validation.ok) return invalid(`ליד לא תקין בקובץ: ${normalized.Email || raw.id}`);
        seen.add(raw.id);
        // רק השדות של ליד. שדות אחרים מהקובץ לא נשמרים
        out.push({
          Name: normalized.Name,
          Email: normalized.Email,
          Company: normalized.Company,
          Phone: normalized.Phone,
          Status: normalized.Status,
          Source: normalized.Source,
          Interest: normalized.Interest,
          id: raw.id.slice(0, 80),
          Created: typeof raw.Created === 'string' ? raw.Created : now().toISOString(),
          Demo: true,
        });
      }
      if (!persist(out)) return storageError();
      requests.clear();
      return { ok: true, count: out.length };
    }

    async function reset() {
      try {
        if (typeof storage.removeItem === 'function') storage.removeItem(key);
        else storage.setItem(key, JSON.stringify({ schemaVersion: SCHEMA_VERSION, leads: [] }));
        requests.clear();
        return { ok: true };
      } catch (_error) {
        return storageError();
      }
    }

    return { list, create, update, replaceAll, reset };
  }

  return { createLeadsStore };
});

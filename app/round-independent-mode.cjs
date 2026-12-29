'use strict';

// Release switch. Select by reviewing a build of this source file, never by a
// URL, file field or browser setting. The original guides use their own gates.
const MODE = 'enabled';
const readOnly = new Set(['check-state','lookup']);
function canStart(mode) { return mode === 'enabled'; }
function canOpen(mode) { return ['enabled','recovery','inspect'].includes(mode); }
function canAct(mode,session,task) {
  if (!canOpen(mode)) return false;
  if (readOnly.has(task)) return true;
  if (mode === 'inspect') return false;
  if (task === 'retire') return !!session.pending;
  // Keep a funded independent round serviceable, even after disabling starts.
  // A deployed-only round cannot be newly funded in this recovery build.
  return mode === 'enabled' || session.proof?.state?.funded === true;
}
module.exports = Object.freeze({MODE,canStart,canOpen,canAct});

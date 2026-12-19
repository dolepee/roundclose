'use strict';

const views = [['board', '/', 'Payout board'], ['organizer', '/organizer', 'Organizer worksheet'], ['reviewer', '/review', 'Reviewer desk']];
function navigation(current,{customBoard=false}={}) {
 return '<nav class="round-nav" aria-label="RoundClose">' + views.map(([id, href, name]) =>
  '<a href="' + href + '"' + (id === current && !(id==='board'&&customBoard) ? ' aria-current="page"' : '') + '>' +
  (id==='board'&&customBoard?'Default payout board':name) + '</a>'
 ).join('') + '</nav>';
}
module.exports = {navigation};

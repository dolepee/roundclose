'use strict';

const views = [['board', '/', 'Payout board'], ['organizer', '/organizer', 'Organizer worksheet'], ['reviewer', '/review', 'Reviewer desk']];
function navigation(current) {
 return '<nav class="round-nav" aria-label="RoundClose">' + views.map(([id, href, name]) =>
  '<a href="' + href + '"' + (id === current ? ' aria-current="page"' : '') + '>' + name + '</a>'
 ).join('') + '</nav>';
}
module.exports = {navigation};

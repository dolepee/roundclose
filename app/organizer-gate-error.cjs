'use strict';
class OrganizerGateError extends Error{
 constructor(message){super(message);this.name='OrganizerGateError';}
}
class TestnetLedgerDrift extends OrganizerGateError{}
function requireCurrentLedger(actual,expected,message){
 if(Number.isSafeInteger(actual)&&actual>expected)throw new TestnetLedgerDrift(message);
 if(actual!==expected)throw new OrganizerGateError(message);
}
module.exports={OrganizerGateError,TestnetLedgerDrift,requireCurrentLedger};

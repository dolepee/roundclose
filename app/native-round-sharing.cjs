'use strict';

const {startNativeRoundSharingDesk}=require('./native-participant-fixture-desk.cjs');
if(require.main===module)startNativeRoundSharingDesk().then(
 desk=>console.log('RoundClose local organizer and participant: '+desk.url),
 ()=>{console.error('Could not start the local share desk. Nothing was signed or sent.');process.exitCode=1;}
);

'use strict';

const {startNativePublicParticipantPreview}=require('./native-participant-fixture-desk.cjs');
if(require.main===module)startNativePublicParticipantPreview().then(
 desk=>console.log('RoundClose local public-entry preview: '+desk.url),
 ()=>{console.error('Could not start the local participant preview. Nothing was signed or sent.');process.exitCode=1;}
);

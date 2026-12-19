// Run: mongosh --quiet --file 02_validate_before.js     (loads checks.js)
load('checks.js');
printjson(runChecks('_raw'));

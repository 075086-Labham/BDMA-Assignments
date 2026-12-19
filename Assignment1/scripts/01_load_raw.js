// Run:  mongosh --quiet retail_a1 01_load_raw.js      (run from the scripts/ folder)
const fs = require('fs');
const dbn = db.getSiblingDB('retail_a1');
dbn.dropDatabase();
for (const c of ['stores','customers','products','orders']) {
  const docs = JSON.parse(fs.readFileSync(`../data/raw/${c}.json`, 'utf8'));
  const r = dbn.getCollection(c + '_raw').insertMany(docs);
  print(`${c}_raw inserted: ${Object.keys(r.insertedIds).length}`);
}
print('\nCollections now in retail_a1:'); printjson(dbn.getCollectionNames());

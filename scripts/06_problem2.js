// PROBLEM 2 - Where is Entire-home supply concentrated in multi-listing ("commercial") hosts? Run: mongosh --quiet airbnb_a2 --file 06_problem2.js
// Metric: commercial_share = Entire home/apt listings whose host has >= 3 listings  /  all Entire home/apt listings (same area)
const L = db.getSiblingDB('airbnb_a2').listings;
const h = t => print('\n===== ' + t + ' =====');
const COMM = {$gte:['$host.listings_count',3]};

h('P2-Q1 Population: Entire home/apt listings (no qc exclusions needed: host.listings_count and room_type have no flagged problems)');
printjson({ all_listings: L.countDocuments(), entire_home: L.countDocuments({room_type:'Entire home/apt'}), entire_home_commercial: L.countDocuments({room_type:'Entire home/apt','host.listings_count':{$gte:3}}) });

h('P2-Q2 Commercial share by borough');
printjson(L.aggregate([
  {$match:{room_type:'Entire home/apt'}},
  {$group:{_id:'$location.neighbourhood_group', entire_homes:{$sum:1}, commercial:{$sum:{$cond:[COMM,1,0]}}}},
  {$addFields:{share_pct:{$multiply:[100,{$divide:['$commercial','$entire_homes']}]}}},
  {$sort:{share_pct:-1}}, {$project:{_id:0, borough:'$_id', entire_homes:1, commercial:1, share_pct:{$round:['$share_pct',2]}}}
]).toArray());

h('P2-Q3 Top 10 neighbourhoods by commercial share (denominator >= 100 entire homes) with 95% margin of error');
printjson(L.aggregate([
  {$match:{room_type:'Entire home/apt'}},
  {$group:{_id:{n:'$location.neighbourhood', b:'$location.neighbourhood_group'}, entire_homes:{$sum:1}, commercial:{$sum:{$cond:[COMM,1,0]}}}},
  {$match:{entire_homes:{$gte:100}}},
  {$addFields:{p:{$divide:['$commercial','$entire_homes']}}},
  {$addFields:{moe_pp:{$multiply:[196,{$sqrt:{$divide:[{$multiply:['$p',{$subtract:[1,'$p']}]},'$entire_homes']}}]}}},
  {$sort:{p:-1}}, {$limit:10},
  {$project:{_id:0, neighbourhood:'$_id.n', borough:'$_id.b', entire_homes:1, commercial:1, share_pct:{$round:[{$multiply:[100,'$p']},1]}, margin_of_error_pp:{$round:['$moe_pp',1]}}}
]).toArray());

h('P2-Q4 How many neighbourhoods qualify (>=100 entire homes), and how many were excluded by the threshold?');
printjson(L.aggregate([
  {$match:{room_type:'Entire home/apt'}}, {$group:{_id:'$location.neighbourhood', n:{$sum:1}}},
  {$group:{_id:null, neighbourhoods_total:{$sum:1}, qualifying_ge_100:{$sum:{$cond:[{$gte:['$n',100]},1,0]}}, listings_in_excluded_neighbourhoods:{$sum:{$cond:[{$lt:['$n',100]},'$n',0]}}}},
  {$project:{_id:0}}
]).toArray());

h('P2-Q5 Sensitivity to the definition of "commercial" (host listings >= 2, 3, 5, 10) by borough');
printjson(L.aggregate([
  {$match:{room_type:'Entire home/apt'}},
  {$group:{_id:'$location.neighbourhood_group', n:{$sum:1}, ge2:{$sum:{$cond:[{$gte:['$host.listings_count',2]},1,0]}}, ge3:{$sum:{$cond:[{$gte:['$host.listings_count',3]},1,0]}}, ge5:{$sum:{$cond:[{$gte:['$host.listings_count',5]},1,0]}}, ge10:{$sum:{$cond:[{$gte:['$host.listings_count',10]},1,0]}}}},
  {$project:{_id:0, borough:'$_id', entire_homes:'$n', pct_ge2:{$round:[{$multiply:[100,{$divide:['$ge2','$n']}]},1]}, pct_ge3:{$round:[{$multiply:[100,{$divide:['$ge3','$n']}]},1]}, pct_ge5:{$round:[{$multiply:[100,{$divide:['$ge5','$n']}]},1]}, pct_ge10:{$round:[{$multiply:[100,{$divide:['$ge10','$n']}]},1]}}},
  {$sort:{pct_ge3:-1}}
]).toArray());

h('P2-Q6 Share of ALL listings by room type that are commercial (context; $lookup to neighbourhoods reference table for a borough check)');
printjson(L.aggregate([
  {$lookup:{from:'neighbourhoods', localField:'location.neighbourhood', foreignField:'neighbourhood', as:'nb'}}, {$unwind:'$nb'},
  {$group:{_id:'$room_type', listings:{$sum:1}, commercial:{$sum:{$cond:[COMM,1,0]}}, borough_mismatch:{$sum:{$cond:[{$ne:['$nb.neighbourhood_group','$location.neighbourhood_group']},1,0]}}}},
  {$project:{_id:0, room_type:'$_id', listings:1, commercial:1, share_pct:{$round:[{$multiply:[100,{$divide:['$commercial','$listings']}]},2]}, borough_mismatch:1}}, {$sort:{share_pct:-1}}
]).toArray());

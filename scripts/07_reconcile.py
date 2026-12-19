"""Independent reconciliation: recompute the key numbers from the SOURCE CSV with pandas and compare with MongoDB results."""
import pandas as pd, numpy as np, pymongo, os
here = os.path.dirname(__file__)
df = pd.read_csv(os.path.join(here, "..", "data", "airbnb_nyc_clean.csv"))
L = pymongo.MongoClient("mongodb://127.0.0.1:27017")["airbnb_a2"].listings
rows = []
def chk(name, pandas_v, mongo_v, tol=0.0):
    ok = abs(float(pandas_v) - float(mongo_v)) <= tol
    rows.append((name, pandas_v, mongo_v, "PASS" if ok else "FAIL"))

chk("Total rows", len(df), L.count_documents({}))
chk("Rows with availability outside 0-365", ((df.availability_365 < 0) | (df.availability_365 > 365)).sum(), L.count_documents({"qc_flags": "availability_out_of_range"}))
mean_p = df.price.mean(); imputed = (abs(df.price - mean_p) < 1e-6)
chk("Rows with imputed price", imputed.sum(), L.count_documents({"qc_flags": "price_imputed_mean"}))
pop = df[(df.availability_365.between(0, 365)) & (~imputed)]
chk("P1 population size", len(pop), L.count_documents({"qc_flags": {"$nin": ["availability_out_of_range", "price_imputed_mean"]}}))
# P1 exact means per borough x room type
pop = pop.assign(rev=pop.price * (365 - pop.availability_365))
g = pop.groupby(["neighbourhood_group", "room_type"]).agg(n=("rev", "size"), mean_rev=("rev", "mean"))
m = {(r["_id"]["b"], r["_id"]["r"]): r for r in L.aggregate([
    {"$match": {"qc_flags": {"$nin": ["availability_out_of_range", "price_imputed_mean"]}}},
    {"$group": {"_id": {"b": "$location.neighbourhood_group", "r": "$room_type"}, "n": {"$sum": 1}, "mean_rev": {"$avg": {"$multiply": ["$pricing.price", {"$subtract": [365, "$availability_365"]}]}}}}])}
chk("P1 groups (borough x room type)", len(g), len(m))
chk("P1 sum of group sizes", g.n.sum(), sum(v["n"] for v in m.values()))
worst = max(abs(g.loc[k, "mean_rev"] - v["mean_rev"]) for k, v in m.items())
chk("P1 max |mean revenue proxy diff| over all groups", 0, worst, tol=1e-6)
# P1 exact (not approximate) medians for the headline groups
for k in [("Brooklyn", "Entire home/apt"), ("Manhattan", "Private room"), ("Manhattan", "Entire home/apt")]:
    sub = pop[(pop.neighbourhood_group == k[0]) & (pop.room_type == k[1])]
    rows.append((f"P1 EXACT median revenue proxy {k[0]} / {k[1]} (Mongo showed approximate)", round(sub.rev.median()), "see 05 output", "INFO"))
# P2
eh = df[df.room_type == "Entire home/apt"]
chk("P2 entire homes", len(eh), L.count_documents({"room_type": "Entire home/apt"}))
chk("P2 commercial entire homes (host listings >= 3)", (eh.calculated_host_listings_count >= 3).sum(), L.count_documents({"room_type": "Entire home/apt", "host.listings_count": {"$gte": 3}}))
bp = eh.groupby("neighbourhood_group").apply(lambda x: 100 * (x.calculated_host_listings_count >= 3).mean())
bm = {r["_id"]: r["s"] for r in L.aggregate([{"$match": {"room_type": "Entire home/apt"}}, {"$group": {"_id": "$location.neighbourhood_group", "s": {"$avg": {"$cond": [{"$gte": ["$host.listings_count", 3]}, 100, 0]}}}}])}
chk("P2 max |borough share diff| (pct points)", 0, max(abs(bp[k] - bm[k]) for k in bp.index), tol=1e-9)
nb = eh.groupby("neighbourhood").agg(n=("id", "size"), c=("calculated_host_listings_count", lambda s: (s >= 3).sum()))
q = nb[nb.n >= 100]; q = q.assign(p=q.c / q.n).sort_values("p", ascending=False)
chk("P2 qualifying neighbourhoods (>=100)", len(q), 61)
chk("P2 top neighbourhood share % (Financial District)", round(100 * q.iloc[0].p, 1), 59.9)
rows.append(("P2 top-1 neighbourhood name", q.index[0], "Financial District", "PASS" if q.index[0] == "Financial District" else "FAIL"))
w = max(len(r[0]) for r in rows)
print(f"{'Check':<{w}} | {'Source CSV (pandas)':>20} | {'MongoDB':>16} | Result")
for r in rows: print(f"{r[0]:<{w}} | {str(r[1]):>20} | {str(r[2]):>16} | {r[3]}")

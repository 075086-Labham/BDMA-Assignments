"""
Assignment 1 - SYNTHETIC retail dataset generator (reproducible: seed = 075086, i.e. 75086 in Python; author: Labham Jain (lj)).
Everything produced here is SYNTHETIC. Data-quality faults are DELIBERATELY injected
(and counted in data/injection_manifest.json) so the cleaning pipeline has something real to find.

Collections:  stores, customers, products, orders (order lines EMBEDDED in orders)
Outputs:      data/raw/*.json  (dirty)   -> loaded into MongoDB as *_raw
"""
import json, random, datetime as dt, os, collections
random.seed(75086)   # seed 075086 (leading zero dropped: Python 3 rejects 075086 as a literal)
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "raw")
os.makedirs(OUT, exist_ok=True)
manifest = collections.OrderedDict()
def note(k, n=1): manifest[k] = manifest.get(k, 0) + n

# ---------- stores ----------
cities = [("Delhi","North"),("Mumbai","West"),("Bengaluru","South"),("Kolkata","East"),("Chennai","South"),("Pune","West"),("Jaipur","North"),("Hyderabad","South")]
stores = []
for i,(c,r) in enumerate(cities, 1):
    stores.append({"store_id": f"S{i:02d}", "city": c, "region": r, "opened": f"20{random.randint(10,20)}-{random.randint(1,12):02d}-01"})

# ---------- products ----------
cats = {"Grocery":(20,400),"Electronics":(500,60000),"Clothing":(200,5000),"Home":(100,12000),"Beauty":(50,3000),"Toys":(100,4000)}
products = []
n = 1
for cat,(lo,hi) in cats.items():
    for k in range(1, 21):
        price = round(random.uniform(lo,hi),2)
        products.append({"product_id": f"P{n:03d}", "name": f"{cat} Item {k}", "category": cat,
                         "unit_price": price, "cost": round(price*random.uniform(.55,.85),2)})
        n += 1

# ---------- customers ----------
first = ["Aarav","Vivaan","Aditya","Ishaan","Diya","Anaya","Meera","Kabir","Riya","Saanvi","Rohan","Neha","Arjun","Pooja","Karan","Sneha"]
last = ["Sharma","Verma","Iyer","Reddy","Das","Singh","Patel","Nair","Gupta","Khan","Joshi","Mehta"]
customers = []
for i in range(1, 501):
    st = random.choice(stores)
    customers.append({"customer_id": f"C{i:04d}", "name": f"{random.choice(first)} {random.choice(last)}",
        "email": f"user{i}@example.com", "city": st["city"],
        "joined": (dt.date(2021,1,1)+dt.timedelta(days=random.randint(0,900))).isoformat(),
        "loyalty_tier": random.choices(["Bronze","Silver","Gold"], [6,3,1])[0]})

# ---------- orders (order lines embedded) ----------
pay = ["Card","UPI","Cash","Wallet"]
orders = []
for i in range(1, 3001):
    cust = random.choice(customers); st = random.choice(stores)
    d = dt.date(2023,1,1)+dt.timedelta(days=random.randint(0,729))
    lines = []
    for _ in range(random.choices([1,2,3,4,5],[35,30,20,10,5])[0]):
        p = random.choice(products); q = random.randint(1,4)
        lines.append({"product_id": p["product_id"], "qty": q, "unit_price": p["unit_price"], "line_total": round(q*p["unit_price"],2)})
    orders.append({"order_id": f"O{i:05d}", "customer_id": cust["customer_id"], "store_id": st["store_id"],
        "order_date": d.isoformat(), "payment_method": random.choice(pay), "status": random.choices(["Delivered","Cancelled","Returned"],[88,7,5])[0],
        "lines": lines, "order_total": round(sum(l["line_total"] for l in lines),2)})

# ---------- INJECT FAULTS (documented, counted) ----------
# 1 exact duplicate orders
for o in random.sample(orders, 25):
    orders.append(json.loads(json.dumps(o))); note("duplicate_orders_exact")
# 2 duplicate customers (same email, new id)
for c in random.sample(customers, 12):
    d = dict(c); d["customer_id"] = f"C{len(customers)+1:04d}"; customers.append(d); note("duplicate_customers_same_email")
# 3 category spelling variants
variants = {"Electronics":["electronics","Electronic","ELECTRONICS"],"Grocery":["grocery ","Groceries"],"Clothing":["clothing","Clothes"]}
for p in products:
    if p["category"] in variants and random.random() < .15:
        p["category"] = random.choice(variants[p["category"]]); note("category_variants")
# 4 payment-method / status variants
for o in random.sample(orders, 60): o["payment_method"] = random.choice(["card","CARD","upi","Upi","cash "]); note("payment_variants")
for o in random.sample(orders, 30): o["status"] = random.choice(["delivered","DELIVERED","canceled"]); note("status_variants")
# 5 type inconsistencies (numbers as strings)
for o in random.sample(orders, 40):
    o["order_total"] = str(o["order_total"]); note("order_total_as_string")
for o in random.sample(orders, 30):
    o["lines"][0]["qty"] = str(o["lines"][0]["qty"]); note("qty_as_string")
# 6 missing values
for c in random.sample(customers, 35): c["email"] = None; note("missing_email")
for c in random.sample(customers, 20): c.pop("loyalty_tier", None); note("missing_loyalty_tier")
for o in random.sample(orders, 18): o["payment_method"] = None; note("missing_payment_method")
# 7 invalid ranges
for o in random.sample(orders, 15): o["lines"][0]["qty"] = random.choice([0,-1,-3]); note("qty_nonpositive")
for p in random.sample(products, 4): p["unit_price"] = -abs(p["unit_price"]); note("negative_unit_price")
# 8 date problems
for o in random.sample(orders, 14): o["order_date"] = "2031-03-15"; note("future_order_date")
for o in random.sample(orders, 16):
    y,m,d_ = o["order_date"].split("-"); o["order_date"] = f"{d_}/{m}/{y}"; note("date_wrong_format_dd/mm/yyyy")
for c in random.sample(customers, 10): c["joined"] = "2035-01-01"; note("future_joined_date")
# 9 broken references
for o in random.sample(orders, 20): o["customer_id"] = f"C{random.randint(9000,9999)}"; note("orphan_customer_id")
for o in random.sample(orders, 12): o["store_id"] = "S99"; note("orphan_store_id")
for o in random.sample(orders, 17): o["lines"][1 if len(o["lines"])>1 else 0]["product_id"] = f"P{random.randint(900,999)}"; note("orphan_product_id")
# 10 total mismatch
for o in random.sample([x for x in orders if isinstance(x["order_total"], float)], 22): o["order_total"] = round(o["order_total"]*1.1+5,2); note("order_total_mismatch")
random.shuffle(orders)

for name,docs in [("stores",stores),("customers",customers),("products",products),("orders",orders)]:
    json.dump(docs, open(os.path.join(OUT, f"{name}.json"),"w"), indent=1)
    print(name, len(docs))
json.dump(manifest, open(os.path.join(OUT,"..","injection_manifest.json"),"w"), indent=1)
print(json.dumps(manifest, indent=1))

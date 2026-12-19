"""Load the source CSV unchanged (apart from JSON-compatible typing) into MongoDB collection airbnb_a2.listings_raw.
Equivalent shell route if you have MongoDB Database Tools:
  mongoimport --db airbnb_a2 --collection listings_raw --type csv --headerline --file ../data/airbnb_nyc_clean.csv
"""
import pandas as pd, pymongo, os
here = os.path.dirname(__file__)
df = pd.read_csv(os.path.join(here, "..", "data", "airbnb_nyc_clean.csv"))
recs = df.to_dict("records")
c = pymongo.MongoClient("mongodb://127.0.0.1:27017")["airbnb_a2"]
c.drop_collection("listings_raw")
c.listings_raw.insert_many(recs)
print("listings_raw inserted:", c.listings_raw.count_documents({}))

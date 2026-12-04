/* city-default.js — GENERATED from data/city.json (tools/city-sync.mjs or the admin Publish button). Do not edit by hand.
 * Embedded so a double-clicked index.html (file://) still has the latest city when fetch is unavailable. */
window.Village = window.Village || {};
window.Village.CITY_DEFAULT = {
 "schema": 1,
 "rev": "baked",
 "updatedAt": null,
 "town": {
  "name": "Maplewood",
  "tagline": "a small town with a lot going on"
 },
 "economy": {
  "startingBalance": 12000,
  "taxPerResident": 30,
  "taxPerWorker": 10,
  "upkeepPerRoadMetre": 4,
  "upkeepPerUtility": 1100,
  "visitBonus": 120
 },
 "happiness": {
  "visitBoost": 0.35
 },
 "progress": {
  "xpPerBuilding": 100,
  "levels": [
   {
    "xp": 0,
    "title": "Newcomer"
   },
   {
    "xp": 500,
    "title": "Regular"
   },
   {
    "xp": 1200,
    "title": "Local"
   },
   {
    "xp": 2200,
    "title": "Neighbour"
   },
   {
    "xp": 3200,
    "title": "Mayor"
   }
  ]
 },
 "overlay": {
  "seed": 7351,
  "residentsScale": 1,
  "workersScale": 1,
  "trafficScale": 1,
  "valueBias": 0,
  "happinessBias": 0
 },
 "quests": [
  {
   "id": "bank",
   "title": "Find the bank",
   "type": "visit",
   "target": "credit-union",
   "xp": 150,
   "intro": "Somebody needs to deposit a cheque before closing. Can you find the credit union?",
   "done": "Cheque deposited. The teller says thanks!"
  },
  {
   "id": "sights",
   "title": "Meet three locals",
   "type": "visitCount",
   "count": 3,
   "xp": 150,
   "intro": "Say hello to any three buildings. Click one to step inside its story.",
   "done": "You are practically on first-name terms with the whole street."
  },
  {
   "id": "hall",
   "title": "Pay a visit to City Hall",
   "type": "visit",
   "target": "cityhall",
   "xp": 150,
   "intro": "The mayor has a question about parking. Head up to City Hall.",
   "done": "Parking is still complicated, but the mayor appreciated the visit."
  },
  {
   "id": "traffic",
   "title": "Chase the traffic",
   "type": "layer",
   "layer": "traffic",
   "xp": 100,
   "intro": "Something is clogging the roundabout. Turn on the Traffic layer (press 7) and have a look.",
   "done": "Aha, rush hour. The circle never stands a chance."
  },
  {
   "id": "night",
   "title": "Night owl",
   "type": "night",
   "xp": 100,
   "intro": "The town looks different after dark. Open the Sky panel and slide the clock to the evening.",
   "done": "Look at those windows glow."
  },
  {
   "id": "rain",
   "title": "Rain check",
   "type": "weather",
   "weather": "rain",
   "xp": 100,
   "intro": "Bring in some weather. Open the Sky panel and pick rain.",
   "done": "Umbrellas out, everybody."
  },
  {
   "id": "care",
   "title": "Care and community",
   "type": "visitCategory",
   "category": "medical",
   "count": 3,
   "xp": 200,
   "intro": "Three medical stops keep this town healthy. Can you find them all?",
   "done": "Healthy town, happy town."
  },
  {
   "id": "snapshot",
   "title": "Say cheese",
   "type": "photo",
   "xp": 100,
   "intro": "Frame a lovely shot in Photo mode (press O).",
   "done": "Frame it, hang it, show everyone."
  }
 ],
 "scenarios": {
  "open": "iframe",
  "byCategory": {
   "medical": {
    "text": "Placeholder scenario: a nervous first-time visitor asks how long the wait will be. Practice calm, empathetic expectation-setting."
   },
   "food": {
    "text": "Placeholder scenario: a table of six arrives with an allergy concern during the dinner rush. Practice clear, confident service recovery."
   },
   "retail": {
    "text": "Placeholder scenario: a customer wants to return an item without a receipt. Practice offering options while staying friendly."
   },
   "auto": {
    "text": "Placeholder scenario: a customer is surprised by a repair estimate. Practice explaining value and asking for the sale."
   },
   "civic": {
    "text": "Placeholder scenario: a resident is frustrated about a permit delay. Practice active listening and a clear next step."
   },
   "finance": {
    "text": "Placeholder scenario: a member asks about a fee they do not understand. Practice plain-language explanation and trust-building."
   },
   "hospitality": {
    "text": "Placeholder scenario: a guest arrives early and the room is not ready. Practice turning a delay into a good first impression."
   },
   "education": {
    "text": "Placeholder scenario: a parent raises a concern at pick-up. Practice professional, reassuring communication."
   },
   "fitness": {
    "text": "Placeholder scenario: a prospective member is unsure about committing. Practice discovery questions before presenting options."
   },
   "services": {
    "text": "Placeholder scenario: a walk-in client is unsure what they need. Practice asking open questions and setting expectations."
   },
   "construction": {
    "text": "Placeholder scenario: a neighbour complains about site noise. Practice listening, acknowledging and following up."
   },
   "residential": {
    "text": "Placeholder scenario: a resident calls about a service visit window. Practice confirming details and closing the loop."
   },
   "utility": {
    "text": "Placeholder scenario: a customer reports low water pressure. Practice gathering facts and giving a realistic timeline."
   }
  }
 },
 "buildings": {
  "hospital": {
   "name": "Riverside General Hospital",
   "category": "medical",
   "sign": "RIVERSIDE GENERAL",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "clinic": {
   "name": "Family Medical Clinic",
   "category": "medical",
   "sign": "FAMILY MEDICAL CLINIC",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "pizza": {
   "name": "Slice House Pizza",
   "category": "food",
   "sign": "SLICE HOUSE PIZZA",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "gas": {
   "name": "Main St Fuel",
   "category": "auto",
   "sign": "MAIN ST FUEL",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "garage": {
   "name": "Main St Garage",
   "category": "auto",
   "sign": "MAIN ST GARAGE",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "construction": {
   "name": "Maple Commons Construction Site",
   "category": "construction",
   "sign": "FUTURE DEVELOPMENT",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "cityhall": {
   "name": "City Hall",
   "category": "civic",
   "sign": "CITY HALL",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "dental": {
   "name": "Bright Smile Dental",
   "category": "medical",
   "sign": "BRIGHT SMILE DENTAL",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "credit-union": {
   "name": "Community Credit Union",
   "category": "finance",
   "sign": "COMMUNITY CREDIT UNION",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "worship": {
   "name": "Hillside House of Worship",
   "category": "civic",
   "sign": "HOUSE OF WORSHIP",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {
    "text": "Placeholder scenario: a first-time visitor is not sure where to go before a gathering. Practice a warm welcome and clear directions."
   },
   "model": null
  },
  "bookstore": {
   "name": "Page & Bean Books + Coffee",
   "category": "retail",
   "sign": "PAGE & BEAN BOOKS + COFFEE",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "watertower": {
   "name": "Town Water Tower",
   "category": "utility",
   "sign": "WATER TOWER",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-pharmacy": {
   "name": "Town Square Pharmacy",
   "category": "retail",
   "sign": "TOWN SQUARE PHARMACY",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-barber": {
   "name": "Sharp Cuts Barber",
   "category": "services",
   "sign": "SHARP CUTS BARBER",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-cleaners": {
   "name": "Spin Cycle Dry Cleaners",
   "category": "services",
   "sign": "SPIN CYCLE DRY CLEANERS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-pet": {
   "name": "Pet Pals Supply",
   "category": "retail",
   "sign": "PET PALS SUPPLY",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-wireless": {
   "name": "Signal Wireless",
   "category": "retail",
   "sign": "SIGNAL WIRELESS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-w1": {
   "name": "Elm Street House 1",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-w2": {
   "name": "Elm Street House 2",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "hotel": {
   "name": "Grand Meridian Hotel",
   "category": "hospitality",
   "sign": "GRAND MERIDIAN",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "electronics": {
   "name": "Volt Electronics",
   "category": "retail",
   "sign": "VOLT ELECTRONICS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "convenience": {
   "name": "Quick Stop Convenience",
   "category": "retail",
   "sign": "QUICK STOP",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "gym": {
   "name": "Pulse Fitness Club",
   "category": "fitness",
   "sign": "PULSE FITNESS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "daycare": {
   "name": "Little Steps Day Care",
   "category": "education",
   "sign": "LITTLE STEPS DAY CARE",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "playground": {
   "name": "Sunny Park Playground",
   "category": "education",
   "sign": "SUNNY PARK",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {
    "text": "Placeholder scenario: a parent reports a small scrape on the playground. Practice calm, honest, reassuring communication."
   },
   "model": null
  },
  "school": {
   "name": "Lincoln Elementary School",
   "category": "education",
   "sign": "LINCOLN ELEMENTARY",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "sportsbar": {
   "name": "Final Whistle Sports Bar & Grill",
   "category": "food",
   "sign": "FINAL WHISTLE SPORTS BAR & GRILL",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "law": {
   "name": "Hartwell & Associates Law Office",
   "category": "services",
   "sign": "HARTWELL & ASSOCIATES",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "chinese": {
   "name": "Jade Garden Chinese Restaurant",
   "category": "food",
   "sign": "JADE GARDEN CHINESE RESTAURANT",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "apts-orchard": {
   "name": "Orchard View Apartments",
   "category": "residential",
   "sign": "ORCHARD VIEW APARTMENTS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "apts-maple": {
   "name": "Maple Court Apartments",
   "category": "residential",
   "sign": "MAPLE COURT APARTMENTS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "office": {
   "name": "Summit Office Building",
   "category": "services",
   "sign": "SUMMIT OFFICE BUILDING",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "usedcars": {
   "name": "Honest Wheels Used Cars",
   "category": "auto",
   "sign": "HONEST WHEELS USED CARS",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o1": {
   "name": "Orchard Lane House 1",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o2": {
   "name": "Orchard Lane House 2",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o3": {
   "name": "Orchard Lane House 3",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o4": {
   "name": "Orchard Lane House 4",
   "category": "residential",
   "sign": "",
   "description": "",
   "hidden": false,
   "stats": {},
   "scenario": {},
   "model": null
  }
 }
};

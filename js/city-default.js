/* city-default.js — GENERATED from data/city.json (tools/city-sync.mjs or the admin Publish button). Do not edit by hand.
 * Embedded so a double-clicked index.html (file://) still has the latest city when fetch is unavailable. */
window.Village = window.Village || {};
window.Village.CITY_DEFAULT = {
 "schema": 3,
 "rev": "baked",
 "updatedAt": null,
 "town": {
  "name": "Maplewood",
  "tagline": "a small town with a lot going on"
 },
 "labels": {},
 "economy": {
  "startingBalance": 0,
  "taxPerResident": 1150,
  "taxPerWorker": 95,
  "upkeepPerRoadMetre": 0,
  "upkeepPerUtility": 0,
  "visitBonus": 1300,
  "monthlyGoal": 500000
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
   "title": "Visit a key account",
   "type": "visit",
   "target": "credit-union",
   "xp": 150,
   "intro": "A long-standing customer would love a quick check-in. Can you find the credit union?",
   "done": "Check-in done. They said you made their week!"
  },
  {
   "id": "sights",
   "title": "Meet three customers",
   "type": "visitCount",
   "count": 3,
   "xp": 150,
   "intro": "Say hello to any three buildings. Click one to step inside its story.",
   "done": "You are practically on first-name terms with the whole street."
  },
  {
   "id": "hall",
   "title": "Win over the town office",
   "type": "visit",
   "target": "cityhall",
   "xp": 150,
   "intro": "City Hall has questions about its service plan. Head over and see how you can help.",
   "done": "A friendly chat and a promising next step. Nicely done."
  },
  {
   "id": "traffic",
   "title": "Chase the delays",
   "type": "layer",
   "layer": "traffic",
   "xp": 100,
   "intro": "A few orders are running late near the roundabout. Turn on Delivery delays (press 7) and have a look.",
   "done": "Found them. The circle is where deliveries love to dawdle."
  },
  {
   "id": "network",
   "title": "Check the network",
   "type": "layer",
   "layer": "water",
   "xp": 100,
   "intro": "Everything runs on the network. Turn on the Network layer (press 2) and see which links are green and which need a hand.",
   "done": "Green is good. Red gets a phone call."
  },
  {
   "id": "tickets",
   "title": "Clear the queue",
   "type": "layer",
   "layer": "tickets",
   "xp": 100,
   "intro": "Support is busy today. Turn on Support tickets (press 9) and spot where the cases are piling up.",
   "done": "Now you know where a helping hand goes the furthest."
  },
  {
   "id": "leads",
   "title": "Spot the next big deal",
   "type": "layer",
   "layer": "leads",
   "xp": 100,
   "intro": "Some neighbours are asking about upgrades. Turn on Sales opportunities (press 0) and follow the glow.",
   "done": "Plenty of promising conversations waiting out there."
  },
  {
   "id": "churn",
   "title": "Keep a customer",
   "type": "layer",
   "layer": "churn",
   "xp": 100,
   "intro": "A few customers might be thinking about leaving. Turn on Churn risk (press C) and see who could use a call.",
   "done": "A quick, kind check-in goes a long way."
  },
  {
   "id": "mood",
   "title": "Take the pulse",
   "type": "layer",
   "layer": "happiness",
   "xp": 100,
   "intro": "How happy are your customers? Turn on Customer satisfaction (press 6) and have a look around.",
   "done": "Mostly sunny moods. Lovely."
  },
  {
   "id": "night",
   "title": "Night owl",
   "type": "night",
   "xp": 100,
   "intro": "Support never really sleeps. Open the Sky panel and slide the clock to the evening.",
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
   "intro": "Three care accounts keep this town healthy. Can you find them all?",
   "done": "Healthy accounts, happy customers."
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
    "text": "Placeholder scenario: a customer reports a slow, patchy connection. Practice gathering facts and giving a realistic timeline."
   }
  }
 },
 "course": {
  "title": "Welcome to Maplewood",
  "scormVersion": "1.2",
  "required": [
   "cityhall",
   "credit-union",
   "pizza",
   "clinic",
   "hotel"
  ],
  "rule": "all",
  "count": 3,
  "masteryScore": null,
  "freeRoam": true,
  "order": [
   "cityhall",
   "credit-union",
   "pizza",
   "clinic",
   "hotel"
  ],
  "prereqs": {}
 },
 "analytics": {
  "enabled": false,
  "includeLearnerId": false
 },
 "buildings": {
  "hospital": {
   "name": "Riverside General Hospital",
   "category": "medical",
   "status": "active",
   "signMatchesName": false,
   "sign": "RIVERSIDE GENERAL",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "clinic": {
   "name": "Family Medical Clinic",
   "category": "medical",
   "status": "active",
   "signMatchesName": true,
   "sign": "FAMILY MEDICAL CLINIC",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "pizza": {
   "name": "Slice House Pizza",
   "category": "food",
   "status": "active",
   "signMatchesName": true,
   "sign": "SLICE HOUSE PIZZA",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "gas": {
   "name": "Main St Fuel",
   "category": "auto",
   "status": "active",
   "signMatchesName": true,
   "sign": "MAIN ST FUEL",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "garage": {
   "name": "Main St Garage",
   "category": "auto",
   "status": "active",
   "signMatchesName": true,
   "sign": "MAIN ST GARAGE",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "construction": {
   "name": "Maple Commons Construction Site",
   "category": "construction",
   "status": "active",
   "signMatchesName": false,
   "sign": "FUTURE DEVELOPMENT",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "cityhall": {
   "name": "City Hall",
   "category": "civic",
   "status": "active",
   "signMatchesName": true,
   "sign": "CITY HALL",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "dental": {
   "name": "Bright Smile Dental",
   "category": "medical",
   "status": "active",
   "signMatchesName": true,
   "sign": "BRIGHT SMILE DENTAL",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "credit-union": {
   "name": "Community Credit Union",
   "category": "finance",
   "status": "active",
   "signMatchesName": true,
   "sign": "COMMUNITY CREDIT UNION",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "worship": {
   "name": "Hillside House of Worship",
   "category": "civic",
   "status": "active",
   "signMatchesName": false,
   "sign": "HOUSE OF WORSHIP",
   "description": "",
   "stats": {},
   "scenario": {
    "text": "Placeholder scenario: a first-time visitor is not sure where to go before a gathering. Practice a warm welcome and clear directions."
   },
   "model": null
  },
  "bookstore": {
   "name": "Page & Bean Books + Coffee",
   "category": "retail",
   "status": "active",
   "signMatchesName": true,
   "sign": "PAGE & BEAN BOOKS + COFFEE",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "watertower": {
   "name": "Town Water Tower",
   "category": "utility",
   "status": "active",
   "signMatchesName": false,
   "sign": "WATER TOWER",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-pharmacy": {
   "name": "Town Square Pharmacy",
   "category": "retail",
   "status": "active",
   "signMatchesName": true,
   "sign": "TOWN SQUARE PHARMACY",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-barber": {
   "name": "Sharp Cuts Barber",
   "category": "services",
   "status": "active",
   "signMatchesName": true,
   "sign": "SHARP CUTS BARBER",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-cleaners": {
   "name": "Spin Cycle Dry Cleaners",
   "category": "services",
   "status": "active",
   "signMatchesName": true,
   "sign": "SPIN CYCLE DRY CLEANERS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-pet": {
   "name": "Pet Pals Supply",
   "category": "retail",
   "status": "active",
   "signMatchesName": true,
   "sign": "PET PALS SUPPLY",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "strip-wireless": {
   "name": "Signal Wireless",
   "category": "retail",
   "status": "active",
   "signMatchesName": true,
   "sign": "SIGNAL WIRELESS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-w1": {
   "name": "Elm Street House 1",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ELM STREET HOUSE 1",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-w2": {
   "name": "Elm Street House 2",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ELM STREET HOUSE 2",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "hotel": {
   "name": "Grand Meridian Hotel",
   "category": "hospitality",
   "status": "active",
   "signMatchesName": false,
   "sign": "GRAND MERIDIAN",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "electronics": {
   "name": "Volt Electronics",
   "category": "retail",
   "status": "active",
   "signMatchesName": true,
   "sign": "VOLT ELECTRONICS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "convenience": {
   "name": "Quick Stop Convenience",
   "category": "retail",
   "status": "active",
   "signMatchesName": false,
   "sign": "QUICK STOP",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "gym": {
   "name": "Pulse Fitness Club",
   "category": "fitness",
   "status": "active",
   "signMatchesName": false,
   "sign": "PULSE FITNESS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "daycare": {
   "name": "Little Steps Day Care",
   "category": "education",
   "status": "active",
   "signMatchesName": true,
   "sign": "LITTLE STEPS DAY CARE",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "playground": {
   "name": "Sunny Park Playground",
   "category": "education",
   "status": "active",
   "signMatchesName": false,
   "sign": "SUNNY PARK",
   "description": "",
   "stats": {},
   "scenario": {
    "text": "Placeholder scenario: a parent reports a small scrape on the playground. Practice calm, honest, reassuring communication."
   },
   "model": null
  },
  "school": {
   "name": "Lincoln Elementary School",
   "category": "education",
   "status": "active",
   "signMatchesName": false,
   "sign": "LINCOLN ELEMENTARY",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "sportsbar": {
   "name": "Final Whistle Sports Bar & Grill",
   "category": "food",
   "status": "active",
   "signMatchesName": true,
   "sign": "FINAL WHISTLE SPORTS BAR & GRILL",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "law": {
   "name": "Hartwell & Associates Law Office",
   "category": "services",
   "status": "active",
   "signMatchesName": false,
   "sign": "HARTWELL & ASSOCIATES",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "chinese": {
   "name": "Jade Garden Chinese Restaurant",
   "category": "food",
   "status": "active",
   "signMatchesName": true,
   "sign": "JADE GARDEN CHINESE RESTAURANT",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "apts-orchard": {
   "name": "Orchard View Apartments",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ORCHARD VIEW APARTMENTS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "apts-maple": {
   "name": "Maple Court Apartments",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "MAPLE COURT APARTMENTS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "office": {
   "name": "Summit Office Building",
   "category": "services",
   "status": "active",
   "signMatchesName": true,
   "sign": "SUMMIT OFFICE BUILDING",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "usedcars": {
   "name": "Honest Wheels Used Cars",
   "category": "auto",
   "status": "active",
   "signMatchesName": true,
   "sign": "HONEST WHEELS USED CARS",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o1": {
   "name": "Orchard Lane House 1",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ORCHARD LANE HOUSE 1",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o2": {
   "name": "Orchard Lane House 2",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ORCHARD LANE HOUSE 2",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o3": {
   "name": "Orchard Lane House 3",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ORCHARD LANE HOUSE 3",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  },
  "house-o4": {
   "name": "Orchard Lane House 4",
   "category": "residential",
   "status": "active",
   "signMatchesName": true,
   "sign": "ORCHARD LANE HOUSE 4",
   "description": "",
   "stats": {},
   "scenario": {},
   "model": null
  }
 },
 "theme": {
  "preset": "sales-support"
 }
};

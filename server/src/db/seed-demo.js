// Synthetic demo-case seed for the prototype. Development only.
// It builds realistic grievance history through the same lifecycle rules as the API:
// filing, assignment, transfer, officer actions, resolution attempts, disputes,
// rework, verification, notifications, audit events, evidence and escalations.
//
// Run: PORT=3001 npm run db:seed-demo
// Safe to re-run: if the demo tracking IDs already exist, the script stops without changes.

import { createHash, randomUUID } from 'node:crypto'
import { pool } from '../config/database.js'
import { env } from '../config/env.js'
import { DEMO_ACCOUNTS } from '../auth/demoAccounts.js'
import { runOverdueCheck } from '../services/escalation.service.js'
import { writeEvidenceFile, removeEvidenceFiles } from '../services/evidence.storage.js'

if (env.nodeEnv !== 'development') {
  throw new Error('Synthetic demo cases can only be seeded in NODE_ENV=development.')
}

const HOUR = 3600000
const DAY = 24 * HOUR

const OFFICER_BY_DEPT = {
  PMC: 'officer',
  WSB: 'officer-wsb',
  MSEDCL: 'officer-msedcl',
  SWD: 'officer-swd',
  TP: 'officer-tp',
  GA: 'officer-ga',
}

const DEPARTMENTS = ['PMC', 'WSB', 'MSEDCL', 'SWD', 'TP', 'GA']

// Each department has 7 cases. The mix covers every status and every category.
// kinds: filed, assigned, in_progress, in_progress_transferred, awaiting, disputed, verified, verified_with_dispute
const CASES = {
  PMC: [
    { kind: 'filed', category: 'roads', priority: 'HIGH', citizen: 'citizen', title: 'Potholes on Karve Road near Nal Stop', desc: 'Three deep potholes have formed near the Nal Stop junction on Karve Road. Two-wheelers swerve into traffic every morning. Please repair the road before the monsoon.', address: 'Karve Road, near Nal Stop', landmark: 'Opposite Nal Stop bus shelter', city: 'Pune' },
    { kind: 'assigned', category: 'roads', priority: 'MEDIUM', title: 'Broken speed breaker at Sinhagad Road', desc: 'The speed breaker near Vitthalwadi is cracked and has loose edges. Vehicles hit it hard at night and the noise wakes nearby homes.', address: 'Sinhagad Road, Vitthalwadi', landmark: 'Near Vitthalwadi signal', city: 'Pune' },
    { kind: 'in_progress_overdue', category: 'roads', priority: 'HIGH', daysAgo: 16, work: 'Site inspected after the cave-in. Barricades are in place and the repair estimate is sent for approval.', work2: 'Repair material is ordered. The road patch work is scheduled with the ward engineer.', claim: '', title: 'Road cave-in near Deccan Gymkhana', desc: 'A large cave-in has opened on the main road near Deccan Gymkhana after pipeline work. Barricades have fallen over and the gap is growing every day.', address: 'Fergusson College Road, Deccan', landmark: 'Near Deccan Gymkhana bus stand', city: 'Pune' },
    { kind: 'awaiting', category: 'posters', priority: 'MEDIUM', citizen: 'citizen', daysAgo: 2.5, work: 'Notice issued to the shop owners and a cleaning team was sent to the wall.', claim: 'All illegal posters were removed and the wall was repainted this morning. Please verify.', title: 'Illegal posters covering Aundh market wall', desc: 'Political and commercial posters cover the entire public wall outside Aundh market. The wall was painted last month and is now fully covered again.', address: 'Aundh Road, near Aundh market', landmark: 'Aundh market main gate', city: 'Pune' },
    { kind: 'disputed', category: 'roads', priority: 'HIGH', citizen: 'citizen', daysAgo: 40, work: 'Divider blocks were inspected and a repair request was raised.', claim: 'The damaged divider blocks on JM Road were replaced and painted with reflective paint.', disputeCode: 'PARTIALLY_FIXED', disputeText: 'Only the paint work was done. The broken divider blocks are still lying on the road and cars still cross into the wrong lane.', title: 'Damaged road divider on JM Road', desc: 'The divider near Balgandharva Chowk is broken and cars are crossing into the wrong lane every evening. The loose blocks are a danger at night.', address: 'Jangli Maharaj Road', landmark: 'Near Balgandharva Chowk', city: 'Pune' },
    { kind: 'verified', category: 'roads', priority: 'MEDIUM', daysAgo: 11, work: 'Footpath inspected and measurement taken for slab replacement.', claim: 'All cracked footpath slabs near the garden were replaced and the edges were fixed.', rating: 5, verifyNote: 'The slabs were replaced within two days. The footpath is safe now.', title: 'Footpath slabs broken at Model Colony', desc: 'Several footpath slabs near the Model Colony garden are cracked and lift up when stepped on. Senior citizens trip here every day.', address: 'Model Colony Road', landmark: 'Near Model Colony garden', city: 'Pune' },
    { kind: 'in_progress', category: 'posters', priority: 'LOW', work: 'The flyover railings were inspected and the advertisers were identified.', work2: 'Removal notices are issued. The banners will be cleared in the next cleaning round.', title: 'Illegal flex banners on FC Road flyover', desc: 'Large flex banners are tied to the railings of the FC Road flyover. They block the view of the road and distract drivers.', address: 'FC Road flyover', landmark: 'Near Fergusson College gate', city: 'Pune' },
  ],
  WSB: [
    { kind: 'filed', category: 'water', priority: 'HIGH', title: 'No water supply in Shivajinagar lane', desc: 'Our lane has had no tap water for three days. Families are buying tankers every morning. The valve near the corner is dry and no one has checked it.', address: 'Shivajinagar, Lane 5', landmark: 'Behind Shivajinagar bus stand', city: 'Pune' },
    { kind: 'assigned', category: 'water', priority: 'MEDIUM', title: 'Low water pressure in Kothrud society', desc: 'Water pressure drops to almost zero in the upper floors of our society every evening. Families are unable to fill their tanks.', address: 'Kothrud, Paud Road', landmark: 'Near Vanaz metro station', city: 'Pune' },
    { kind: 'in_progress', category: 'water', priority: 'HIGH', work: 'Valve team checked the line and found a leak in the main pipe joint.', work2: 'Excavation started around the leaking joint. Tanker supply is arranged for nearby homes.', title: 'Leaking main pipe near Rajaram Bridge', desc: 'A main water pipe is leaking near Rajaram Bridge and clean water is flowing into the drain for two days. The road side is getting waterlogged.', address: 'Karve Road, Rajaram Bridge', landmark: 'Below Rajaram Bridge', city: 'Pune' },
    { kind: 'in_progress_transferred', category: 'water', priority: 'HIGH', work: 'Water supply isolated and the pipeline joint was clamped by the water team.', work2: 'Road surface repair started after the water leak was sealed. Damaged asphalt is being removed.', title: 'Water pipeline leak flooding Sinhagad Road', desc: 'A broken water pipeline is flooding the service road near Hingne. The road surface is now damaged and small vehicles are skidding.', address: 'Sinhagad Road, Hingne', landmark: 'Near Hingne school', city: 'Pune' },
    { kind: 'awaiting', category: 'water', priority: 'HIGH', citizen: 'citizen2', daysAgo: 3, work: 'Tanker supplied for the day and water samples were collected from two taps.', claim: 'The tank was flushed, the leaking inlet was sealed and the water samples tested clean. Please confirm the water is clear.', title: 'Contaminated water in Warje taps', desc: 'Tap water in our area is brown and smells since yesterday. Two children have fallen sick after drinking it. The water needs urgent testing.', address: 'Warje Malwadi Road', landmark: 'Near Warje water tank', city: 'Pune' },
    { kind: 'disputed', category: 'water', priority: 'MEDIUM', citizen: 'citizen2', daysAgo: 3, work: 'Tanker schedule checked with the contractor.', claim: 'The water tanker was sent to the society and the supply was restored.', disputeCode: 'WORK_NOT_DONE', disputeText: 'The tanker came once for photos and did not return. The tank is still dry and residents are still waiting on the road.', title: 'Water tanker not reaching Bavdhan', desc: 'The daily water tanker has not reached our society for four days. The tank is empty and residents are waiting on the road with buckets.', address: 'Bavdhan Budruk', landmark: 'Near Bavdhan cricket ground', city: 'Pune' },
    { kind: 'verified', category: 'water', priority: 'LOW', daysAgo: 74, work: 'The leaking fountain valve was inspected and the spare part was arranged.', claim: 'The fountain valve was replaced and the surrounding paving was dried and cleaned.', rating: 4, verifyNote: 'The fountain was repaired and the paving was cleaned. Good work.', title: 'Broken drinking water fountain at Sarasbaug', desc: 'The public drinking water fountain outside Sarasbaug has been leaking for a week and the surrounding paving is waterlogged.', address: 'Sarasbaug Road', landmark: 'Outside Sarasbaug garden gate', city: 'Pune' },
  ],
  MSEDCL: [
    { kind: 'filed', category: 'electricity', priority: 'HIGH', title: 'Power cut in Dattawadi lane every night', desc: 'Our lane loses power every night around 9 pm and stays dark till midnight. The transformer makes a loud humming sound and sparks twice.', address: 'Dattawadi, Lane 3', landmark: 'Near Dattawadi primary school', city: 'Pune' },
    { kind: 'assigned', category: 'electricity', priority: 'HIGH', title: 'Broken street light pole near Hadapsar', desc: 'A street light pole was bent by a truck and is hanging over the footpath. Wires are exposed and people are walking under it.', address: 'Hadapsar Gadital', landmark: 'Opposite Hadapsar bus depot', city: 'Pune' },
    { kind: 'in_progress_overdue', category: 'electricity', priority: 'HIGH', daysAgo: 8, work: 'Transformer inspected and the feeder load was checked. The area was marked unsafe.', work2: 'The damaged transformer part is requested from the store. A shutdown is planned for replacement.', title: 'Transformer sparking in Bibwewadi', desc: 'A distribution transformer near the vegetable market is sparking during rain. Residents have moved their children indoors and keep away from the pole.', address: 'Bibwewadi Road', landmark: 'Near Bibwewadi market', city: 'Pune' },
    { kind: 'awaiting', category: 'electricity', priority: 'MEDIUM', citizen: 'citizen', daysAgo: 2.75, work: 'The lane wiring was checked and the faulty cable stretch was located.', claim: 'The faulty cable stretch was replaced and all six street lights in the lane are working now.', title: 'Street lights off in Baner lane', desc: 'All six street lights in our lane have been off for four nights. The lane is completely dark and unsafe for walkers and children.', address: 'Baner, Lane 8', landmark: 'Near Baner bridge', city: 'Pune' },
    { kind: 'verified_with_dispute', category: 'electricity', priority: 'HIGH', citizen: 'citizen', daysAgo: 44, work: 'The hanging cable was tied back to the pole with a clamp.', claim: 'The loose cable was tied back to the pole and the footpath is clear.', disputeCode: 'PROBLEM_RETURNED', disputeText: 'The cable came loose again within a day and is still hanging at head height. Walkers have to bend to pass.', rework: 'Re-inspection done after the dispute. The cable was re-routed through insulated brackets and tested.', claim2: 'The cable has been re-routed through insulated brackets and tested. It is now well above head height.', rating: 5, verifyNote: 'The wire is now fixed properly. Thank you for the quick rework.', title: 'Loose electric wire over Pashan footpath', desc: 'A loose electric cable is hanging low over the footpath near Pashan lake road. Walkers have to bend to pass and children touch it while playing.', address: 'Pashan Lake Road', landmark: 'Near Pashan lake entrance', city: 'Pune' },
    { kind: 'verified', category: 'electricity', priority: 'MEDIUM', daysAgo: 15, work: 'The lamp and its driver were checked. The lamp was found dead.', claim: 'The street light lamp near Swargate bus stand was replaced and tested.', rating: 5, verifyNote: 'The light was replaced and is now working. The corner feels safe at night.', title: 'Street light not working near Swargate', desc: 'The street light on the corner near Swargate bus stand has been off for a week. The whole corner is dark at night and people avoid walking there.', address: 'Swargate', landmark: 'Near Swargate bus stand', city: 'Pune' },
    { kind: 'verified', category: 'electricity', priority: 'MEDIUM', daysAgo: 78, work: 'The meter box was inspected and the loose door hinge was noted.', claim: 'The meter box door was fixed with a new hinge and the exposed switches were covered.', rating: 4, verifyNote: 'The meter box door was fixed. The wires are covered now.', title: 'Electric meter box damaged in Sahakar Nagar', desc: 'The meter box on our building wall is damaged and the door is hanging open with live switches visible to everyone passing by.', address: 'Sahakar Nagar', landmark: 'Near Sahakar Nagar market', city: 'Pune' },
  ],
  SWD: [
    { kind: 'filed', category: 'garbage', priority: 'MEDIUM', title: 'Garbage not collected from Erandwane lane', desc: 'The garbage truck has not come to our lane for five days. Bins are overflowing and stray dogs are tearing the bags on the road.', address: 'Erandwane, Lane 2', landmark: 'Near Erandwane ground', city: 'Pune' },
    { kind: 'assigned', category: 'garbage', priority: 'MEDIUM', title: 'Overflowing dustbin near Kothrud depot', desc: 'The municipal dustbin near the depot is overflowing and waste is spreading on the road. The smell is bad in the morning.', address: 'Kothrud Depot Road', landmark: 'Near PMPML depot', city: 'Pune' },
    { kind: 'in_progress', category: 'garbage', priority: 'MEDIUM', work: 'The spot was inspected. Extra collection bins are needed behind the market.', work2: 'Two extra bins are placed and night collection is added to the route.', title: 'Illegal dumping behind Pimple Saudagar market', desc: 'Shopkeepers are dumping waste behind the market every night. It is blocking the footpath and attracting mosquitoes and stray dogs.', address: 'Pimple Saudagar Road', landmark: 'Behind Pimple Saudagar market', city: 'Pune' },
    { kind: 'awaiting', category: 'garbage', priority: 'HIGH', citizen: 'citizen2', daysAgo: 2.6, work: 'The spot was located and the removal vehicle was called.', claim: 'The animal was removed and the area was washed and sprayed with disinfectant.', title: 'Dead dog near Aundh ITI road', desc: 'A dead animal is lying near the ITI road side and the smell is spreading. It needs to be removed and the area cleared at the earliest.', address: 'Aundh ITI Road', landmark: 'Near ITI gate', city: 'Pune' },
    { kind: 'awaiting', category: 'garbage', priority: 'MEDIUM', citizen: 'citizen2', daysAgo: 2.9, work: 'The debris was measured and a removal truck was booked.', claim: 'The construction waste was cleared from the footpath and the bridge side was swept clean.', title: 'Construction waste on Karve Nagar bridge', desc: 'Construction debris is dumped on the bridge footpath and people are forced to walk on the road with moving traffic.', address: 'Karve Nagar Bridge', landmark: 'On the bridge footpath', city: 'Pune' },
    { kind: 'disputed', category: 'garbage', priority: 'HIGH', citizen: 'citizen', daysAgo: 17, work: 'The open plot was inspected and a warning notice was issued.', claim: 'The waste was cleared from the plot and a no-burning notice was served to the caretaker.', disputeCode: 'PROBLEM_RETURNED', disputeText: 'The burning stopped for two days and started again yesterday evening. Smoke is entering nearby houses again.', title: 'Garbage burning in Warje open plot', desc: 'Waste is being burnt in the open plot every evening. The smoke enters nearby houses and children are coughing at night.', address: 'Warje, near Tapodham', landmark: 'Behind Tapodham bus stop', city: 'Pune' },
    { kind: 'verified', category: 'garbage', priority: 'MEDIUM', citizen: 'citizen2', daysAgo: 78, work: 'The broken bin was lifted for replacement and the road was washed.', claim: 'The broken bin was replaced with a new one and the leaking waste was cleared.', rating: 5, verifyNote: 'The new bin was installed and the road is clean now.', closedEscalations: true, title: 'Leaking garbage bin near Shaniwar Wada', desc: 'The bin near Shaniwar Wada is broken and leachate is leaking on the road. The smell is strong near the gate.', address: 'Shaniwar Wada Road', landmark: 'Near Shaniwar Wada gate', city: 'Pune' },
  ],
  TP: [
    { kind: 'filed', category: 'traffic', priority: 'HIGH', title: 'Traffic signal off at Swargate junction', desc: 'The traffic signal at the Swargate junction is not working. Vehicles are crossing from all sides and the junction is chaotic in the morning.', address: 'Swargate Junction', landmark: 'Near Swargate flyover', city: 'Pune' },
    { kind: 'assigned', category: 'traffic', priority: 'MEDIUM', title: 'Broken traffic barrier on University Road', desc: 'A traffic barrier on University Road is broken and lying on the road near the divider. It is causing sudden lane changes at night.', address: 'University Road, near Gandhi Bhavan', landmark: 'Near Gandhi Bhavan', city: 'Pune' },
    { kind: 'in_progress', category: 'traffic', priority: 'HIGH', work: 'The stand was visited and the cab drivers were warned about parking in two rows.', work2: 'Extra cones and a tow vehicle are requested for evening enforcement.', title: 'Illegal parking outside Deccan bus stand', desc: 'Cabs are parked in two rows outside the Deccan bus stand and blocking the bus entry lane. Buses are waiting on the main road.', address: 'Deccan Bus Stand Road', landmark: 'Outside Deccan bus stand', city: 'Pune' },
    { kind: 'awaiting', category: 'traffic', priority: 'MEDIUM', citizen: 'citizen', daysAgo: 2.8, work: 'The signal timing was checked with the traffic control room.', claim: 'The signal timing was corrected and the queue is now clearing in one cycle.', title: 'Traffic signal timing wrong at Kothrud junction', desc: 'The signal at the Kothrud junction stays red for too long and the queue reaches the flyover every morning.', address: 'Kothrud Junction', landmark: 'Near Kothrud flyover', city: 'Pune' },
    { kind: 'disputed', category: 'traffic', priority: 'LOW', citizen: 'citizen2', daysAgo: 48, work: 'The spot was inspected and the old board posts were checked.', claim: 'A new no parking board was installed near the chowk.', disputeCode: 'PARTIALLY_FIXED', disputeText: 'One board was put back but cars are still parked on the footpath every evening. There is no enforcement.', title: 'No parking board missing near JM Road', desc: 'The no parking board was removed after the metro work and cars are parked on the footpath all day. Pedestrians have to walk on the road.', address: 'JM Road, near Goodluck Chowk', landmark: 'Near Goodluck Chowk', city: 'Pune' },
    { kind: 'verified', category: 'traffic', priority: 'MEDIUM', citizen: 'citizen2', daysAgo: 19, work: 'The crossing was inspected with the ward officer and paint work was scheduled.', claim: 'The zebra crossing was repainted and the side kerb was cleaned.', rating: 5, verifyNote: 'The zebra crossing is bright and visible again. Thank you.', title: 'Zebra crossing paint faded at Shivajinagar', desc: 'The zebra crossing near the Shivajinagar court has faded completely. School children cross here daily and drivers do not slow down.', address: 'Shivajinagar, court road', landmark: 'Near Shivajinagar court', city: 'Pune' },
    { kind: 'verified', category: 'traffic', priority: 'LOW', citizen: 'citizen', daysAgo: 82, work: 'The bent sign was photographed and a new sign was requested.', claim: 'The damaged speed limit sign was replaced with a new board.', rating: 4, verifyNote: 'The new sign is straight and easy to read from the road.', title: 'School zone speed sign damaged', desc: 'The speed limit sign outside the school is bent and not readable from the road. Drivers pass at high speed in the school zone.', address: 'Bhandarkar Road', landmark: 'Outside Kalmadi school', city: 'Pune' },
  ],
  GA: [
    { kind: 'assigned', category: 'other', priority: 'MEDIUM', title: 'Stray cattle blocking Paud Road service lane', desc: 'A group of stray cattle sits on the service lane every night and people on two-wheelers swerve around them. An accident happened last week.', address: 'Paud Road, Karvenagar', landmark: 'Near Karvenagar bridge', city: 'Pune' },
    { kind: 'in_progress', category: 'other', priority: 'MEDIUM', work: 'The toilet was inspected. The lock was found changed by a local shopkeeper.', work2: 'The key has been taken back and the cleaning contract is being re-assigned.', title: 'Public toilet in Kothrud locked during day', desc: 'The public toilet near the bus stop is locked during working hours. Citizens are forced to use the roadside and the area is getting dirty.', address: 'Kothrud bus stop', landmark: 'Near Kothrud bus stand', city: 'Pune' },
    { kind: 'awaiting', category: 'other', priority: 'HIGH', citizen: 'citizen2', daysAgo: 2.7, work: 'The drain line was inspected and the missing cover was measured.', claim: 'A new cover was placed and a warning board was painted around the manhole.', title: 'Open manhole on NIBM Road footpath', desc: 'An uncovered drain manhole on the NIBM Road footpath is a danger at night. Two people have already fallen in and the opening is wide.', address: 'NIBM Road, Kondhwa', landmark: 'Near NIBM main gate', city: 'Pune' },
    { kind: 'disputed', category: 'other', priority: 'LOW', citizen: 'citizen', daysAgo: 79, work: 'The garden benches were inspected and a rope was tied around the broken ones.', claim: 'The broken benches were repaired and the nails were removed.', disputeCode: 'WORK_NOT_DONE', disputeText: 'The bench was only roped off. The broken pieces and nails are still there and children still sit on the edges.', title: 'Broken bench at Sarasbaug garden', desc: 'The benches near the garden entrance are broken and nails are sticking out. Children sit on the edges and one child got hurt last week.', address: 'Sarasbaug Garden', landmark: 'Near main gate', city: 'Pune' },
    { kind: 'verified', category: 'other', priority: 'MEDIUM', citizen: 'citizen2', daysAgo: 50, work: 'The footpath was measured and the shopkeepers were given verbal notices.', claim: 'The display stands were removed from the footpath and a clear walking path was marked.', rating: 4, verifyNote: 'The footpath is clear now. Shops have moved their stands inside.', title: 'Encroachment on Laxmi Road footpath', desc: 'Shops have extended their display stands across the whole footpath on Laxmi Road. Pedestrians are forced to walk on the road in the crowd.', address: 'Laxmi Road', landmark: 'Near Tulshibaug', city: 'Pune' },
    { kind: 'verified', category: 'other', priority: 'LOW', citizen: 'citizen', daysAgo: 21, work: 'The fallen board was removed from the footpath and stored safely.', claim: 'The fallen information board was fixed back on its posts and the footpath was cleared.', rating: 5, verifyNote: 'The board is back up and the footpath is clear. Good work.', title: 'Public signboard fallen near Alka Talkies', desc: 'The public information board near Alka Talkies has fallen and is blocking half the footpath. People step onto the road to pass.', address: 'Alka Talkies Chowk', landmark: 'Near Alka Talkies', city: 'Pune' },
    { kind: 'verified', category: 'other', priority: 'LOW', citizen: 'citizen2', daysAgo: 82, work: 'The park gate was inspected and a welder was called for the repair.', claim: 'The park gate hinge was welded and a new latch was fitted.', rating: 5, verifyNote: 'The park gate is fixed and closes properly now. Thank you.', title: 'Broken park gate in Sahakar Nagar', desc: 'The iron gate of the public park is broken and hanging. Children play inside and stray dogs enter at night.', address: 'Sahakar Nagar park', landmark: 'Near Sahakar Nagar garden', city: 'Pune' },
  ],
}

// Small valid files for demo evidence downloads.
const EVIDENCE_FILES = {
  png: { extension: 'png', mediaType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') },
  jpg: { extension: 'jpg', mediaType: 'image/jpeg', buffer: Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64') },
  pdf: { extension: 'pdf', mediaType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 320 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 62>>stream\nBT /F1 12 Tf 20 100 Td (The Loop demo inspection report.) Tj ET\nendstream\nendobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'ascii') },
}

const accounts = new Map(DEMO_ACCOUNTS.map((account) => [account.key, account]))
const year = new Date().getUTCFullYear()
const trackingIds = []
let nextSuffix = 90001
for (const deptCode of DEPARTMENTS) {
  for (let k = 0; k < CASES[deptCode].length; k += 1) trackingIds.push(`GR-${year}-${nextSuffix++}`)
}

function plannedOwner(c) {
  return c.citizen || 'citizen'
}

const existing = await pool.query('SELECT tracking_id FROM grievances WHERE tracking_id = ANY($1::text[])', [trackingIds])
if (existing.rowCount) {
  console.info(`[demo-data] Demo cases already present (${existing.rowCount} found). No changes made.`)
  await pool.end()
  process.exit(0)
}

const userRows = await pool.query('SELECT u.id, u.email, u.role FROM users u WHERE u.email = ANY($1::text[]) AND u.is_active', [DEMO_ACCOUNTS.map((a) => a.email)])
const userByEmail = new Map(userRows.rows.map((row) => [row.email, row]))
const demoUsers = new Map()
for (const [key, account] of accounts) {
  const user = userByEmail.get(account.email)
  if (!user) throw new Error(`The demo account "${key}" is missing. Run npm run auth:provision-demos first.`)
  demoUsers.set(key, { ...account, userId: user.id })
}
const assigner = demoUsers.get('assigner')

const departmentRows = await pool.query('SELECT id, code FROM departments WHERE is_active')
const departments = new Map(departmentRows.rows.map((row) => [row.code, row]))
const ruleRows = await pool.query(`SELECT sr.id, sr.category, sr.resolution_hours, sr.department_id, sr.followup_hours, d.code AS department_code
  FROM sla_rules sr JOIN departments d ON d.id = sr.department_id WHERE sr.is_active`)
const rules = new Map(ruleRows.rows.map((row) => [row.category, {
  id: row.id, resolutionHours: row.resolution_hours, followupHours: row.followup_hours, departmentCode: row.department_code,
}]))
for (const deptCode of DEPARTMENTS) {
  if (!departments.has(deptCode)) throw new Error(`Department ${deptCode} is missing. Run npm run db:seed first.`)
}

const nowMs = Date.now()
const writtenFiles = []
const client = await pool.connect()

function filedDaysAgo(deptIndex, k, c) {
  if (typeof c.daysAgo === 'number') return c.daysAgo
  if (c.kind === 'filed') return 0.5 + ((deptIndex + k) % 4) * 0.3
  if (c.kind === 'assigned') return 0.4 + ((deptIndex + k) % 3) * 0.15
  if (c.kind === 'awaiting') return 2.5 + ((deptIndex + k) % 3) * 0.2
  // Older cases land in the last three calendar months for the public trend chart.
  return [66, 36, 6][k % 3] + deptIndex * 2 + k
}

async function seedCase(c, trackingId, deptIndex, k) {
  const DAYS_AGO = filedDaysAgo(deptIndex, k, c)
  const filedMs = nowMs - DAYS_AGO * DAY
  const filedAt = new Date(filedMs)
  const citizen = demoUsers.get(plannedOwner(c))
  const rule = rules.get(c.category)
  if (!citizen) throw new Error(`Missing citizen account for ${c.title}.`)
  if (!rule) throw new Error(`Missing SLA rule for category ${c.category}.`)
  const id = randomUUID()
  const baseDept = rule.departmentCode
  let status = 'FILED'
  let assignmentId = null
  let currentOfficer = null
  let firstAttemptMs = null
  let currentDeptCode = baseDept

  const audit = (actorId, atMs, eventType, entityType, entityId, metadata) => client.query(
    `INSERT INTO audit_events (grievance_id, actor_user_id, event_type, entity_type, entity_id, metadata, created_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
    [id, actorId, eventType, entityType, entityId, JSON.stringify(metadata), new Date(atMs)],
  )
  const notify = (recipientId, type, payload, atMs) => {
    const read = nowMs - atMs > 36 * HOUR
    const readAt = read ? new Date(Math.min(atMs + HOUR, nowMs)) : null
    return client.query(
      `INSERT INTO notifications (recipient_user_id, grievance_id, type, payload, created_at, read_at)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6)`,
      [recipientId, id, type, JSON.stringify(payload), new Date(atMs), readAt],
    )
  }
  const addEvidence = async ({ uploadedBy, actionId = null, attemptId = null, name, kind, atMs }) => {
    const file = EVIDENCE_FILES[kind]
    const { storageKey, filePath } = await writeEvidenceFile(env.evidenceStorageDirectory, { extension: file.extension, buffer: file.buffer })
    writtenFiles.push(filePath)
    const sha256 = createHash('sha256').update(file.buffer).digest('hex')
    await client.query(
      `INSERT INTO evidence (id, grievance_id, uploaded_by, officer_action_id, resolution_attempt_id, storage_key, original_filename, media_type, size_bytes, sha256, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [randomUUID(), id, uploadedBy, actionId, attemptId, storageKey, name, file.mediaType, file.buffer.length, sha256, new Date(atMs)],
    )
  }

  const lat = (18.5089 + ((deptIndex * 7 + k) % 17) * 0.004).toFixed(6)
  const lng = (73.8259 + ((deptIndex * 5 + k) % 19) * 0.005).toFixed(6)
  await client.query(
    `INSERT INTO grievances (id, tracking_id, citizen_id, category, title, description, address, landmark, city, latitude, longitude,
       priority, sla_rule_id, target_department_id, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [id, trackingId, citizen.userId, c.category, c.title, c.desc, c.address, c.landmark, c.city, lat, lng,
      c.priority || 'MEDIUM', rule.id, departments.get(baseDept).id, filedAt],
  )
  await audit(citizen.userId, filedMs, 'GRIEVANCE_FILED', 'GRIEVANCE', null, { publicTitle: 'Grievance filed.', publicNote: 'Your grievance was filed.' })

  const assign = async ({ deptCode, officerKey, atMs, handoff = null }) => {
    const dept = departments.get(deptCode)
    const officer = demoUsers.get(officerKey)
    if (!handoff) {
      await client.query(
        'INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by, assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [randomUUID(), id, dept.id, officer.userId, assigner.userId, new Date(atMs)],
      )
      const newAssignment = (await client.query('SELECT id FROM assignments WHERE grievance_id=$1 AND ended_at IS NULL', [id])).rows[0].id
      assignmentId = newAssignment
      currentOfficer = officer.userId
      const deadline = new Date(atMs + rule.resolutionHours * HOUR)
      await client.query(
        `UPDATE grievances SET status='ASSIGNED', department_id=$2, current_officer_id=$3, current_assignment_id=$4,
           sla_started_at=$5, sla_deadline_at=$6, sla_duration_hours=$7, version=version+1 WHERE id=$1`,
        [id, dept.id, officer.userId, assignmentId, new Date(atMs), deadline, rule.resolutionHours],
      )
      status = 'ASSIGNED'
      currentDeptCode = deptCode
      await audit(assigner.userId, atMs, 'ASSIGNED', 'ASSIGNMENT', assignmentId, { department: null, publicTitle: 'Assigned to department', publicNote: 'The case was assigned for review.' })
      await notify(officer.userId, 'GRIEVANCE_ASSIGNED', { trackingId, title: 'New grievance assigned', body: `${trackingId} is now assigned to you.` }, atMs)
    } else {
      await client.query('UPDATE assignments SET ended_at=$2, handoff_reason=$3 WHERE id=$1', [assignmentId, new Date(atMs), handoff])
      const newAssignmentId = randomUUID()
      await client.query(
        'INSERT INTO assignments (id, grievance_id, department_id, officer_id, assigned_by, assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [newAssignmentId, id, dept.id, officer.userId, assigner.userId, new Date(atMs)],
      )
      assignmentId = newAssignmentId
      currentOfficer = officer.userId
      currentDeptCode = deptCode
      await client.query(
        `UPDATE grievances SET department_id=$2, current_officer_id=$3, current_assignment_id=$4, version=version+1 WHERE id=$1`,
        [id, dept.id, officer.userId, assignmentId],
      )
      await audit(assigner.userId, atMs, 'TRANSFERRED', 'ASSIGNMENT', assignmentId, { department: null, publicTitle: 'Case reassigned', publicNote: 'The case was transferred for continued handling.' })
      await notify(officer.userId, 'GRIEVANCE_TRANSFERRED', { trackingId, title: 'Grievance transferred to you', body: `${trackingId} is now assigned to you.` }, atMs)
    }
  }

  const addAction = async ({ atMs, actionType, note }) => {
    const actionId = randomUUID()
    await client.query(
      `INSERT INTO officer_actions (id, grievance_id, officer_id, assignment_id, action_type, note, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [actionId, id, currentOfficer, assignmentId, actionType, note, new Date(atMs)],
    )
    if (status === 'ASSIGNED' || status === 'DISPUTED') {
      await client.query("UPDATE grievances SET status='IN_PROGRESS', version=version+1 WHERE id=$1", [id])
      status = 'IN_PROGRESS'
    }
    await audit(currentOfficer, atMs, 'OFFICER_ACTION_RECORDED', 'OFFICER_ACTION', actionId, { actionType, publicTitle: 'Officer work recorded.', publicNote: 'Work is underway.' })
    await notify(citizen.userId, 'OFFICER_ACTION', { trackingId, title: 'Officer work recorded', body: `${trackingId}: ${actionType} was recorded.` }, atMs)
    return actionId
  }

  const submitAttempt = async ({ atMs, number, claim }) => {
    const attemptId = randomUUID()
    await client.query(
      `INSERT INTO resolution_attempts (id, grievance_id, officer_id, assignment_id, attempt_number, claim_text, status, submitted_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,'SUBMITTED',$7,$7)`,
      [attemptId, id, currentOfficer, assignmentId, number, claim, new Date(atMs)],
    )
    if (number === 1) {
      firstAttemptMs = atMs
      await client.query(
        "UPDATE grievances SET status='AWAITING_CITIZEN_VERIFICATION', sla_stopped_at=$2, version=version+1 WHERE id=$1",
        [id, new Date(atMs)],
      )
    } else {
      await client.query("UPDATE grievances SET status='AWAITING_CITIZEN_VERIFICATION', version=version+1 WHERE id=$1", [id])
    }
    status = 'AWAITING_CITIZEN_VERIFICATION'
    await audit(currentOfficer, atMs, 'RESOLUTION_SUBMITTED', 'RESOLUTION_ATTEMPT', attemptId, { attemptNumber: number, publicTitle: 'Resolution submitted.', publicNote: 'The resolution is awaiting citizen verification.' })
    await notify(citizen.userId, 'RESOLUTION_SUBMITTED', { trackingId, title: 'Resolution submitted', body: `${trackingId} is awaiting your verification.` }, atMs)
    return attemptId
  }

  const accept = async ({ atMs, attemptId, number, rating, comment }) => {
    await client.query(
      `INSERT INTO citizen_verifications (resolution_attempt_id, grievance_id, citizen_id, outcome, note, rating, responded_at)
       VALUES ($1,$2,$3,'ACCEPT',$4,$5,$6)`,
      [attemptId, id, citizen.userId, comment, rating, new Date(atMs)],
    )
    await client.query("UPDATE resolution_attempts SET status='ACCEPTED', responded_at=$2 WHERE id=$1", [attemptId, new Date(atMs)])
    await client.query("UPDATE grievances SET status='VERIFIED_RESOLVED', version=version+1 WHERE id=$1", [id])
    status = 'VERIFIED_RESOLVED'
    await audit(citizen.userId, atMs, 'CITIZEN_ACCEPTED', 'RESOLUTION_ATTEMPT', attemptId, { attemptNumber: number, publicTitle: 'Resolution accepted.', publicNote: 'The citizen confirmed the resolution.' })
    await notify(currentOfficer, 'CITIZEN_ACCEPTED', { trackingId, title: 'Citizen accepted resolution', body: `${trackingId} was verified as resolved by the citizen.` }, atMs)
  }

  const dispute = async ({ atMs, attemptId, number, reasonCode, explanation }) => {
    await client.query(
      `INSERT INTO citizen_verifications (resolution_attempt_id, grievance_id, citizen_id, outcome, note, rating, responded_at)
       VALUES ($1,$2,$3,'DISPUTE',$4,1,$5)`,
      [attemptId, id, citizen.userId, explanation, new Date(atMs)],
    )
    await client.query(
      `INSERT INTO disputes (resolution_attempt_id, grievance_id, citizen_id, reason_code, explanation, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [attemptId, id, citizen.userId, reasonCode, explanation, new Date(atMs)],
    )
    await client.query("UPDATE resolution_attempts SET status='DISPUTED', responded_at=$2 WHERE id=$1", [attemptId, new Date(atMs)])
    await client.query("UPDATE grievances SET status='DISPUTED', version=version+1 WHERE id=$1", [id])
    status = 'DISPUTED'
    await audit(citizen.userId, atMs, 'CITIZEN_DISPUTED', 'RESOLUTION_ATTEMPT', attemptId, { attemptNumber: number, publicTitle: 'Resolution disputed.', publicNote: 'The citizen disputed the closure.' })
    await notify(currentOfficer, 'CITIZEN_DISPUTED', { trackingId, title: 'Citizen disputed resolution', body: `${trackingId} was disputed by the citizen and is reopened.` }, atMs)
  }

  const workNote = c.work || `Site inspected for: ${c.title}.`
  const claimText = c.claim || `${c.title}: the work is completed and the site is clear. Please verify.`
  const verifyNote = c.verifyNote || 'The issue is fixed. Thank you.'
  const rating = c.rating ?? 5
  const disputeText = c.disputeText || 'The work is not done yet. The problem is still visible at the site.'
  const compact = DAYS_AGO < 5
  const suffix = trackingId.split('-').at(-1)

  if (c.kind === 'filed') return

  if (c.kind === 'assigned') {
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: filedMs + 0.4 * HOUR })
    return
  }

  if (c.kind === 'in_progress' || c.kind === 'in_progress_overdue') {
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: filedMs + 0.7 * HOUR })
    await addAction({ atMs: filedMs + 8 * HOUR, actionType: 'INSPECTION', note: workNote })
    const actionId = await addAction({ atMs: filedMs + 1.2 * DAY, actionType: 'REPAIR_WORK', note: c.work2 || 'Repair work started on site and material has been arranged.' })
    await addEvidence({ uploadedBy: currentOfficer, actionId, name: `inspection-report-${suffix}.pdf`, kind: 'pdf', atMs: filedMs + 1.2 * DAY })
    return
  }

  if (c.kind === 'in_progress_transferred') {
    await assign({ deptCode: 'WSB', officerKey: OFFICER_BY_DEPT.WSB, atMs: filedMs + 0.7 * HOUR })
    await addAction({ atMs: filedMs + 1 * DAY, actionType: 'INSPECTION', note: workNote })
    await assign({ deptCode: 'PMC', officerKey: OFFICER_BY_DEPT.PMC, atMs: filedMs + 3 * DAY, handoff: 'Pipeline joint sealed. Road surface repair needs the Public Works team.' })
    const actionId = await addAction({ atMs: filedMs + 4 * DAY, actionType: 'REPAIR_WORK', note: c.work2 || 'Road repair work started after the water leak was sealed.' })
    await addEvidence({ uploadedBy: currentOfficer, actionId, name: `site-photo-${suffix}.png`, kind: 'png', atMs: filedMs + 4 * DAY })
    return
  }

  if (c.kind === 'awaiting') {
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: filedMs + 0.5 * HOUR })
    await addEvidence({ uploadedBy: citizen.userId, name: `before-photo-${suffix}.jpg`, kind: 'jpg', atMs: filedMs + 2 * HOUR })
    await addAction({ atMs: filedMs + 4 * HOUR, actionType: 'INSPECTION', note: workNote })
    const attemptId = await submitAttempt({ atMs: filedMs + 1 * DAY, number: 1, claim: claimText })
    await addEvidence({ uploadedBy: currentOfficer, attemptId, name: `work-proof-${suffix}.png`, kind: 'png', atMs: filedMs + 1 * DAY })
    return
  }

  if (c.kind === 'disputed') {
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: filedMs + (compact ? 0.3 : 0.7) * HOUR })
    await addEvidence({ uploadedBy: citizen.userId, name: `before-photo-${suffix}.jpg`, kind: 'jpg', atMs: filedMs + 0.2 * DAY })
    await addAction({ atMs: filedMs + (compact ? 6 : 24) * HOUR, actionType: 'INSPECTION', note: workNote })
    const attemptId = await submitAttempt({ atMs: filedMs + (compact ? 1.5 : 3) * DAY, number: 1, claim: claimText })
    await addEvidence({ uploadedBy: currentOfficer, attemptId, name: `work-proof-${suffix}.png`, kind: 'png', atMs: filedMs + (compact ? 1.5 : 3) * DAY })
    await dispute({ atMs: filedMs + (compact ? 2 : 3.4) * DAY, attemptId, number: 1, reasonCode: c.disputeCode || 'WORK_NOT_DONE', explanation: disputeText })
    return
  }

  if (c.kind === 'verified') {
    const assignMs = filedMs + 0.7 * HOUR
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: assignMs })
    await addEvidence({ uploadedBy: citizen.userId, name: `before-photo-${suffix}.jpg`, kind: 'jpg', atMs: filedMs + 0.2 * DAY })
    await addAction({ atMs: filedMs + 18 * HOUR, actionType: 'INSPECTION', note: workNote })
    const attemptMs = filedMs + 3 * DAY
    const attemptId = await submitAttempt({ atMs: attemptMs, number: 1, claim: claimText })
    await addEvidence({ uploadedBy: currentOfficer, attemptId, name: `after-repair-${suffix}.png`, kind: 'png', atMs: attemptMs })
    await accept({ atMs: filedMs + 3.5 * DAY, attemptId, number: 1, rating, comment: verifyNote })

    if (c.closedEscalations) {
      const deadlineMs = assignMs + rule.resolutionHours * HOUR
      for (const [level, offsetHours] of [[1, 0.5], [2, 2]]) {
        const triggeredAt = deadlineMs + offsetHours * HOUR
        if (triggeredAt <= attemptMs) {
          await client.query(
            `INSERT INTO escalations (grievance_id, sla_rule_id, level, kind, triggered_at, resolved_at, status)
             VALUES ($1,$2,$3,'DEPARTMENT_SLA',$4,$5,'CLOSED')`,
            [id, rule.id, level, new Date(triggeredAt), new Date(attemptMs)],
          )
        }
      }
    }
    return
  }

  if (c.kind === 'verified_with_dispute') {
    const assignMs = filedMs + 0.5 * HOUR
    await assign({ deptCode: baseDept, officerKey: OFFICER_BY_DEPT[baseDept], atMs: assignMs })
    await addEvidence({ uploadedBy: citizen.userId, name: `before-photo-${suffix}.jpg`, kind: 'jpg', atMs: filedMs + 0.2 * DAY })
    await addAction({ atMs: filedMs + 1 * DAY, actionType: 'INSPECTION', note: workNote })
    const firstAttemptMs = filedMs + 3 * DAY
    const attempt1 = await submitAttempt({ atMs: firstAttemptMs, number: 1, claim: claimText })
    await addEvidence({ uploadedBy: currentOfficer, attemptId: attempt1, name: `first-attempt-${suffix}.png`, kind: 'png', atMs: firstAttemptMs })
    await dispute({ atMs: filedMs + 3.2 * DAY, attemptId: attempt1, number: 1, reasonCode: c.disputeCode || 'PROBLEM_RETURNED', explanation: disputeText })
    const reworkMs = filedMs + 5 * DAY
    const reworkActionId = await addAction({ atMs: reworkMs, actionType: 'REINSPECTION', note: c.rework || 'Re-inspection done after the citizen dispute and a durable fix is planned.' })
    await addEvidence({ uploadedBy: currentOfficer, actionId: reworkActionId, name: `rework-report-${suffix}.pdf`, kind: 'pdf', atMs: reworkMs })
    const secondAttemptMs = filedMs + 5.5 * DAY
    const attempt2 = await submitAttempt({ atMs: secondAttemptMs, number: 2, claim: c.claim2 || `${c.title}: rework completed after the citizen dispute. Please verify again.` })
    await addEvidence({ uploadedBy: currentOfficer, attemptId: attempt2, name: `final-repair-${suffix}.png`, kind: 'png', atMs: secondAttemptMs })
    await accept({ atMs: filedMs + 6 * DAY, attemptId: attempt2, number: 2, rating, comment: verifyNote })
    return
  }

  throw new Error(`Unknown demo case kind: ${c.kind}`)
}

try {
  console.info('[demo-data] Creating synthetic demo cases...')
  await client.query('BEGIN')
  let index = 0
  for (let deptIndex = 0; deptIndex < DEPARTMENTS.length; deptIndex += 1) {
    const deptCode = DEPARTMENTS[deptIndex]
    for (let k = 0; k < CASES[deptCode].length; k += 1) {
      await seedCase(CASES[deptCode][k], trackingIds[index], deptIndex, k)
      index += 1
    }
  }
  await client.query('COMMIT')
  console.info(`[demo-data] Inserted ${index} demo grievances.`)
} catch (error) {
  await client.query('ROLLBACK')
  await removeEvidenceFiles(writtenFiles)
  console.error(`[demo-data] Seed failed: ${error.message}`)
  process.exitCode = 1
} finally {
  client.release()
}

if (!process.exitCode) {
  try {
    const result = await runOverdueCheck(pool, new Date())
    console.info(`[demo-data] Overdue check: ${result.created} escalations opened, ${result.closed} closed.`)
  } catch (error) {
    console.error(`[demo-data] Overdue check failed: ${error.message}`)
    process.exitCode = 1
  }
  await pool.end()
} else {
  await pool.end()
}

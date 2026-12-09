const MasterCalendarEvent = require('../models/MasterCalendarEvent');

// ── Seed data: recurring Andhra Pradesh monitoring calendar ──────────
// Fixed-date state observances are exact; lunar festivals carry "Date varies
// each year" and should be re-dated annually by an operator. The client is the
// Jana Sena Party (president and Deputy CM Pawan Kalyan), a partner in the
// TDP-led NDA coalition, so client-leadership dates are JSP's; coalition and
// opposition dates are kept because they drive the conversation around JSP.
const RECURRING_SEED = [
  { slNo: 1, occasion: 'New Year celebrations', date: '1 January', monitoringRange: '30 Dec – 2 Jan', keywords: 'New Year, Visakhapatnam, RK Beach, Vijayawada, drunk driving, crowd, traffic', remarks: 'Law & order — city crowds' },
  { slNo: 2, occasion: 'Bhogi, Makara Sankranti and Kanuma', date: '13 – 16 January', monitoringRange: '12 Jan – 17 Jan', keywords: 'Sankranti, సంక్రాంతి, Bhogi, భోగి, Kanuma, kodi pandalu, cockfight, కోడి పందేలు, Godavari, Bhimavaram', remarks: 'Biggest Telugu festival — cockfight betting in the Godavari districts is a recurring law-and-order story' },
  { slNo: 3, occasion: 'Republic Day', date: '26 January', monitoringRange: '25 Jan – 27 Jan', keywords: 'Republic Day, Governor, tableau, Amaravati, Vijayawada parade', remarks: 'State function — speeches by the Governor and CM' },
  { slNo: 4, occasion: 'Andhra Pradesh Legislature — Budget Session', date: 'February – March', monitoringRange: 'Session duration', keywords: 'AP assembly, budget, Super Six allocation, Governor address, walkout, YSRCP boycott, question hour', remarks: 'Date varies each year' },
  { slNo: 5, occasion: 'Maha Shivaratri (Srisailam, Kotappakonda, Srikalahasti)', date: 'February/March', monitoringRange: '± 2 days', keywords: 'Maha Shivaratri, శివరాత్రి, Srisailam, Kotappakonda, Srikalahasti, devotees, crowd', remarks: 'Crowd management — date varies' },
  { slNo: 6, occasion: 'Jana Sena Party Formation Day (Avirbhava Dinotsavam)', date: '14 March', monitoringRange: '13 Mar – 15 Mar', keywords: 'Jana Sena formation day, జనసేన ఆవిర్భావ దినోత్సవం, Pawan Kalyan speech, Janasainikulu, Pithapuram', remarks: 'Client party anniversary — founded 14 March 2014; PK\'s annual address' },
  { slNo: 7, occasion: 'Ugadi (Telugu New Year)', date: 'March/April', monitoringRange: '± 2 days', keywords: 'Ugadi, ఉగాది, panchangam, Telugu new year, Ugadi awards', remarks: 'High priority — date varies' },
  { slNo: 8, occasion: 'Sri Rama Navami (Vontimitta state celebration, Bhadrachalam)', date: 'March/April', monitoringRange: '± 2 days', keywords: 'Sri Rama Navami, శ్రీరామనవమి, Vontimitta, Kalyanam, pattu vastralu', remarks: 'State-sponsored celebration at Vontimitta — date varies' },
  { slNo: 9, occasion: 'Dr. B.R. Ambedkar Jayanti', date: '14 April', monitoringRange: '13 Apr – 15 Apr', keywords: 'Ambedkar Jayanti, SC sub-classification, reservation, Ambedkar statue Vijayawada, Dalit', remarks: 'Dalit politics — SC sub-categorisation is live in AP' },
  { slNo: 10, occasion: 'Chief Minister N. Chandrababu Naidu birthday', date: '20 April', monitoringRange: '19 Apr – 21 Apr', keywords: 'Chandrababu Naidu birthday, CBN, చంద్రబాబు పుట్టినరోజు, TDP', remarks: 'Coalition leader' },
  { slNo: 11, occasion: 'Amaravati capital relaunch anniversary', date: '2 May', monitoringRange: '1 May – 3 May', keywords: 'Amaravati, అమరావతి, capital works, PM Modi, land pooling, farmers', remarks: 'Relaunched by PM Modi on 2 May 2025 — progress claims and land-pooling complaints' },
  { slNo: 12, occasion: 'TDP Mahanadu and NTR Jayanti', date: '27 – 29 May', monitoringRange: '26 May – 30 May', keywords: 'Mahanadu, మహానాడు, NTR Jayanti, ఎన్టీఆర్ జయంతి, TDP, Nara Lokesh', remarks: 'Coalition partner\'s annual conclave — coalition-seat and JSP-TDP relations come up' },
  { slNo: 13, occasion: '2024 election results anniversary', date: '4 June', monitoringRange: '3 Jun – 5 Jun', keywords: 'election results, 164 seats, JSP 21 of 21, 100% strike rate, Kootami victory', remarks: 'Client milestone — JSP won all 21 seats it contested' },
  { slNo: 14, occasion: 'NDA government anniversary (sworn in 12 June 2024)', date: '12 June', monitoringRange: '11 Jun – 14 Jun', keywords: 'coalition government anniversary, Kootami, Pawan Kalyan Deputy CM, report card, Super Six, YSRCP criticism', remarks: 'Client leadership — PK sworn in as Deputy CM on 12 Jun 2024' },
  { slNo: 15, occasion: 'Talliki Vandanam disbursement window', date: 'June', monitoringRange: 'School reopening', keywords: 'Talliki Vandanam, తల్లికి వందనం, mothers, school fees, ₹15000, beneficiaries left out', remarks: 'Super Six scheme — payment complaints peak at school reopening' },
  { slNo: 16, occasion: 'Alluri Sitarama Raju Jayanti', date: '4 July', monitoringRange: '3 Jul – 5 Jul', keywords: 'Alluri Sitarama Raju, అల్లూరి సీతారామరాజు, tribal, Alluri district, Paderu', remarks: 'Tribal pride — Alluri Sitharama Raju district' },
  { slNo: 17, occasion: 'YSR Jayanti', date: '8 July', monitoringRange: '7 Jul – 9 Jul', keywords: 'YSR Jayanti, YS Rajasekhara Reddy, వైఎస్ఆర్ జయంతి, Jagan, YSRCP, Idupulapaya', remarks: 'Opposition mobilisation date' },
  { slNo: 18, occasion: 'Monsoon — Godavari and Krishna floods', date: 'July – September', monitoringRange: 'Whole season', keywords: 'Godavari floods, Krishna floods, Prakasam barrage, Budameru, Polavaram, relief, evacuation, వరదలు', remarks: 'Relief and Panchayat Raj response falls on JSP-held departments' },
  { slNo: 19, occasion: 'Independence Day', date: '15 August', monitoringRange: '14 Aug – 16 Aug', keywords: 'Independence Day, flag hoisting, Har Ghar Tiranga, Vijayawada', remarks: 'State function' },
  { slNo: 20, occasion: 'Chiranjeevi birthday', date: '22 August', monitoringRange: '21 Aug – 23 Aug', keywords: 'Chiranjeevi birthday, Mega Star, మెగాస్టార్, Konidela family, fans', remarks: 'Pawan Kalyan\'s elder brother — mega-fan mobilisation spills into JSP' },
  { slNo: 21, occasion: 'Telugu Language Day (Gidugu Ramamurthy Jayanti)', date: '29 August', monitoringRange: '28 Aug – 30 Aug', keywords: 'Telugu Bhasha Dinotsavam, తెలుగు భాషా దినోత్సవం, Gidugu, English medium, Telugu medium', remarks: 'Language-of-instruction politics' },
  { slNo: 22, occasion: 'Pawan Kalyan birthday', date: '2 September', monitoringRange: '1 Sep – 3 Sep', keywords: 'Pawan Kalyan birthday, పవన్ కళ్యాణ్ పుట్టినరోజు, PK birthday, Power Star, Janasena, HBD PK, service programmes', remarks: 'Client leader — highest-volume day of the year for the client; also YSR death anniversary (2 Sep 2009), so YSRCP mobilises the same day' },
  { slNo: 23, occasion: 'Vinayaka Chavithi', date: 'August/September', monitoringRange: '± 3 days', keywords: 'Vinayaka Chavithi, వినాయక చవితి, Ganesh, immersion, procession, pandal permissions', remarks: 'Communal sensitivity in some towns — date varies' },
  { slNo: 24, occasion: 'Tirumala Srivari Brahmotsavam', date: 'September/October', monitoringRange: 'Nine days', keywords: 'Brahmotsavam, బ్రహ్మోత్సవాలు, Tirumala, TTD, Garuda Seva, laddu, darshan', remarks: 'TTD governance — laddu and TTD controversies recur' },
  { slNo: 25, occasion: 'Vijayawada Dasara (Kanaka Durga) and Vijayadashami', date: 'September/October', monitoringRange: '10 days', keywords: 'Dasara, దసరా, Kanaka Durga, Indrakeeladri, Vijayawada, Navaratri, crowd', remarks: 'State festival — crowd management; date varies' },
  { slNo: 26, occasion: 'Bay of Bengal cyclone season', date: 'October – December', monitoringRange: 'Whole season', keywords: 'cyclone, తుఫాను, IMD, landfall, Kakinada, Machilipatnam, Nellore, crop loss, relief', remarks: 'Coastal districts incl. Pithapuram (Kakinada) — relief response scrutinised' },
  { slNo: 27, occasion: 'Deepavali', date: 'October/November', monitoringRange: '± 2 days', keywords: 'Deepavali, దీపావళి, firecrackers, Sivakasi, fire accidents', remarks: 'Date varies each year' },
  { slNo: 28, occasion: 'Andhra Pradesh State Formation Day', date: '1 November', monitoringRange: '31 Oct – 2 Nov', keywords: 'AP formation day, ఆంధ్రప్రదేశ్ అవతరణ దినోత్సవం, Potti Sriramulu, 1 November', remarks: 'Which date the state observes (1 Nov or 2 Jun) has been political since 2014 — check the current government order' },
  { slNo: 29, occasion: 'Andhra Pradesh Legislature — Winter/Monsoon Session', date: 'September / November – December', monitoringRange: 'Session duration', keywords: 'AP assembly session, walkout, LoP status, YSRCP boycott, bills', remarks: 'Date varies each year' },
  { slNo: 30, occasion: 'Amarajeevi Potti Sriramulu death anniversary', date: '15 December', monitoringRange: '14 Dec – 16 Dec', keywords: 'Potti Sriramulu, పొట్టి శ్రీరాములు, Amarajeevi, Andhra state', remarks: 'Telugu identity — Andhra State movement' },
  { slNo: 31, occasion: 'Y. S. Jagan Mohan Reddy birthday', date: '21 December', monitoringRange: '20 Dec – 22 Dec', keywords: 'Jagan birthday, జగన్ పుట్టినరోజు, YSRCP, HBD YS Jagan', remarks: 'Opposition leader — YSRCP mobilisation date' },
  { slNo: 32, occasion: 'Christmas', date: '25 December', monitoringRange: '24 Dec – 26 Dec', keywords: 'Christmas, church, pastors honorarium, conversion', remarks: 'Religious sensitivity' },
  { slNo: 33, occasion: 'Vangaveeti Mohana Ranga death anniversary', date: '26 December', monitoringRange: '25 Dec – 27 Dec', keywords: 'Vangaveeti Ranga, వంగవీటి రంగా, Kapu, Vijayawada', remarks: 'Kapu politics — core JSP constituency; date drives Kapu mobilisation' },
  { slNo: 34, occasion: 'Babri demolition anniversary', date: '6 December', monitoringRange: '5 Dec – 7 Dec', keywords: 'Babri Masjid, anniversary', remarks: 'Sensitive date' },
];

// Ensure recurring seed events exist in the DB (replaces old data with updated list)
const seedRecurringEvents = async () => {
  try {
    // Remove old seed data and re-insert the current seed list
    const existing = await MasterCalendarEvent.find({ isRecurring: true, createdBy: 'system' });
    const existingSlNos = new Set(existing.map(e => e.slNo));
    const seedSlNos = new Set(RECURRING_SEED.map(e => e.slNo));

    // Delete old system events whose slNo no longer exists in seed
    for (const evt of existing) {
      if (!seedSlNos.has(evt.slNo)) {
        await MasterCalendarEvent.deleteOne({ _id: evt._id });
      }
    }

    // Upsert all seed events
    for (const evt of RECURRING_SEED) {
      await MasterCalendarEvent.findOneAndUpdate(
        { isRecurring: true, slNo: evt.slNo },
        { $set: { ...evt, isRecurring: true, createdBy: 'system' } },
        { upsert: true, new: true }
      );
    }
    console.log(`[MasterCalendar] ${RECURRING_SEED.length} Andhra Pradesh recurring events seeded`);
  } catch (err) {
    console.error('[MasterCalendar] Seed error:', err.message);
  }
};

// ── CRUD controllers ──────────────────────────────────────

const listEvents = async (req, res) => {
  try {
    const { recurring } = req.query;
    const query = {};
    if (recurring === 'true') query.isRecurring = true;
    else if (recurring === 'false') query.isRecurring = false;

    const events = await MasterCalendarEvent.find(query).sort({ slNo: 1, createdAt: -1 });
    res.json(events);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const createEvent = async (req, res) => {
  try {
    const { occasion, date, monitoringRange, keywords, remarks, isRecurring } = req.body;
    if (!occasion || !date) {
      return res.status(400).json({ message: 'Occasion and date are required' });
    }

    // Auto-assign slNo
    const maxDoc = await MasterCalendarEvent.findOne({ isRecurring: !!isRecurring })
      .sort({ slNo: -1 }).select('slNo').lean();
    const slNo = (maxDoc?.slNo || 0) + 1;

    const event = await MasterCalendarEvent.create({
      slNo,
      occasion,
      date,
      monitoringRange: monitoringRange || '',
      keywords: keywords || '',
      remarks: remarks || '',
      isRecurring: !!isRecurring,
      createdBy: req.user?.email || 'unknown'
    });

    res.status(201).json(event);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updateEvent = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    const event = await MasterCalendarEvent.findOne({ id });
    if (!event) return res.status(404).json({ message: 'Event not found' });

    const allowedFields = ['occasion', 'date', 'monitoringRange', 'keywords', 'remarks'];
    for (const field of allowedFields) {
      if (updates[field] !== undefined) event[field] = updates[field];
    }
    await event.save();
    res.json(event);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const deleteEvent = async (req, res) => {
  try {
    const { id } = req.params;
    const event = await MasterCalendarEvent.findOne({ id });
    if (!event) return res.status(404).json({ message: 'Event not found' });

    await MasterCalendarEvent.deleteOne({ id });
    res.json({ message: 'Event deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  seedRecurringEvents,
  listEvents,
  createEvent,
  updateEvent,
  deleteEvent
};

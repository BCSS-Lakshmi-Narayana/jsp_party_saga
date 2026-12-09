/**
 * newsWatch — offline developments tracked through news headlines (all
 * monitored outlets in the state, not only headlines naming the leader).
 *
 * Social posts show what people say online; strikes, pay demands, court orders
 * and the assembly calendar show up first in the news. Each item counts
 * headlines in the report window and keeps the latest ones as evidence. `issue`
 * links an item to the online issue it feeds (an agendaThemes `issue` label,
 * services/politicalReportService). `group` must stay 'workforce' or
 * 'calendar' — frontend/src/lib/politicalReports.js splits the panel on it.
 *
 * Telugu has no \b, so short words carry (?<![ఀ-౿]); words may be separated by
 * a zero-width non-joiner as well as a space ([\u200c\s]*), as in agendaThemes.
 * The workforce items are the AP groups that strike most often and whose
 * departments include Pawan Kalyan's (panchayat staff, rural-water and
 * sanitation workers); they are watches, not claims that a strike is on.
 */
module.exports = [
    // Panchayat secretaries / sanitation workers / rural water supply staff — Deputy CM's departments.
    { key: 'panchayat_staff', label: 'Panchayat and sanitation workers', rx: /(పంచాయతీ[\u200c\s]*(కార్యదర్శ|సిబ్బంది|కార్మిక)|పారిశుద్ధ్య[\u200c\s]*కార్మిక|గ్రీన్[\u200c\s]*అంబాసిడర్)[^।|]{0,60}(సమ్మె|ఆందోళన|నిరసన|ధర్నా)|(సమ్మె|ఆందోళన|నిరసన|ధర్నా)[^।|]{0,60}(పంచాయతీ[\u200c\s]*కార్యదర్శ|పారిశుద్ధ్య[\u200c\s]*కార్మిక)|(panchayat secretar(y|ies)|sanitation workers|green ambassadors)[^|]{0,60}(strike|protest|agitation|dharna)/i,
        issue: 'Rural roads and drinking water', group: 'workforce', owner: 'Panchayat Raj & Rural Development department (Deputy CM Pawan Kalyan)' },
    { key: 'sachivalayam', label: 'Village/ward secretariat employees', rx: /సచివాలయ[\u200c\s]*(ఉద్యోగ|సిబ్బంది)|grama ?\/? ?ward sachivalayam|village secretariat (staff|employees)/i,
        issue: null, group: 'workforce', owner: 'GSWS department' },
    { key: 'employees_prc_da', label: "Employees' PRC, DA and arrears", rx: /(?<![ఀ-౿])పీఆర్సీ|(?<![ఀ-౿])డీఏ(?![ఀ-౿])|కరువు[\u200c\s]*భత్య|\bPRC\b|\bDA\b|dearness allowance|arrears|బకాయిల/,
        issue: null, group: 'workforce', owner: 'Finance department' },
    { key: 'anganwadi_asha', label: 'Anganwadi and ASHA workers', rx: /అంగన్\u200c?వాడీ|అంగన్వాడీ|ఆశా[\u200c\s]*(వర్కర్|కార్యకర్త)|anganwadi|asha workers/i,
        issue: null, group: 'workforce', owner: 'Women & Child Welfare and Health departments' },
    // Recruitment, not pay: DSC 2026 notified ~13 Oct 2026; Mega DSC "scam" charge; JSP-office jobs fraud (Nov 2026).
    { key: 'dsc', label: 'DSC / teacher recruitment', rx: /డీఎస్సీ|\bDSC\b|teacher recruitment/i, issue: 'Jobs and recruitment', group: 'workforce',
        owner: 'School Education department' },
    { key: 'rtc_staff', label: 'APSRTC staff and Stree Shakti load', rx: /\bAPSRTC\b|ఆర్టీసీ[^।|]{0,40}(సమ్మె|ఆందోళన|కండక్టర్|డ్రైవర్|రద్దీ)|rental bus owners/i,
        issue: 'Super Six delivery', group: 'workforce', owner: 'Transport department' },
    { key: 'session', label: 'Assembly session', rx: /అసెంబ్లీ[\u200c\s]*సమావేశ|శాసనసభ[\u200c\s]*సమావేశ|ప్రత్యేక[\u200c\s]*సమావేశ|(winter|monsoon|budget|special) session|assembly session/i, group: 'calendar' },
    { key: 'local_polls', label: 'Local body elections', rx: /స్థానిక[\u200c\s]*సంస్థల[\u200c\s]*ఎన్నిక|సర్పంచ్[\u200c\s]*ఎన్నిక|పంచాయతీ[\u200c\s]*ఎన్నిక|ఎంపీటీసీ|జెడ్పీటీసీ|local body (poll|election)|panchayat (poll|election)|\bZPTC\b|\bMPTC\b/i, group: 'calendar' },
    // Assembly ratified the 132nd Amendment (delimitation + 33% women's reservation) on 7 Dec 2026.
    { key: 'delimitation', label: "Delimitation and women's reservation", rx: /నియోజకవర్గాల[\u200c\s]*పునర్విభజన|పునర్విభజన|మహిళా[\u200c\s]*రిజర్వేషన్|delimitation|women'?s reservation/i, group: 'calendar' },
    { key: 'cyclone', label: 'Cyclone and flood warnings', rx: /తుఫాన|తుపాను|అల్పపీడన|వాయుగుండ|cyclone|depression over|flood alert/i,
        issue: 'Cyclone and drought relief', group: 'calendar', owner: 'Revenue (Disaster Management) department' },
];

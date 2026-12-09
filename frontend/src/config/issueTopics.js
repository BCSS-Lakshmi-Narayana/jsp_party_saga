/**
 * The ONE issue taxonomy every page shows and filters on — the same 15 values
 * the backend stores as Grievance.analysis.topic (= analysis.grievance_type),
 * Alert.campaign_topic and NewsArticle.campaign_topic
 * (backend/src/services/campaignTaxonomy.js). Never add a page-local list.
 */
export const ISSUE_TOPICS = [
  'Elections & Politics',
  'Governance & Administration',
  'Employment & Jobs',
  'Health Services',
  'Roads & Transport',
  'Law & Order',
  'Corruption',
  'Education',
  'Agriculture & Farmers',
  'Pensions & Welfare',
  'Water Supply',
  'Electricity',
  'Housing & Land',
  'Environment',
  'Sanitation & Waste',
];

export default ISSUE_TOPICS;

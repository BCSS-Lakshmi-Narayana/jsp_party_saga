// node scripts/test_noise_post.js : the "nothing here" check, with real posts it must hide and must keep. No database, no model.
const { isEmptyPost } = require('../src/utils/noisePost');
const cases = [
  [true, { platform: 'x', text: '@APPOLICE100 @APDeputyCMO @jagograhakjago' }],
  [true, { platform: 'x', text: '@PawanKalyan ❤️🙏 https://t.co/abc' }],
  [false, { platform: 'x', text: '@PawanKalyan OG 4K re-release trailer 🔥' }],
  [false, { platform: 'youtube', text: 'పవన్ కళ్యాణ్ సినిమా ట్రైలర్ అదిరింది' }],
  [false, { platform: 'x', text: '@PawanKalyan ❤️', quoted: 'జల సంరక్షణలో ఆంధ్రప్రదేశ్ నంబర్ వన్' }],
  [false, { platform: 'x', text: '@APDeputyCMO', replyTo: 'No Ambulance, Pregnant Woman Carried 7 km' }],
  [false, { platform: 'x', text: '#SeizeTheLiarPK @PawanKalyan' }],
  [false, { platform: 'x', text: 'సినిమా ప్రమోషన్స్ కోసం పాలు వదలట్లేదు #PackageStarPK' }],
  [false, { platform: 'x', text: 'నా హీరో నా పొలిటికల్ హీరో Pawan Kalyan గారు' }],
  [false, { platform: 'facebook', text: 'Film star turned Deputy CM visits Pithapuram' }],
  [false, { platform: 'x', text: 'Roads in our village are broken' }],
  [false, { platform: 'facebook', text: '' }],
];
let bad = 0;
for (const [want, post] of cases) { const got = isEmptyPost(post); if (got !== want) { bad += 1; console.log('FAIL', want, got, post.text); } }
console.log(`${cases.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);

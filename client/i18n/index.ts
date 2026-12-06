// i18n configuration — English, Hindi, Marathi
// Usage: import { useTranslation } from '@/i18n'; const { t } = useTranslation();

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';
import * as SecureStore from 'expo-secure-store';

export type SupportedLanguage = 'en' | 'hi' | 'mr';
const LANG_KEY = 'rc_language';

const en = {
  common: {
    loading: 'Loading…',
    retry: 'Retry',
    cancel: 'Cancel',
    save: 'Save',
    done: 'Done',
    next: 'Next',
    back: 'Back',
    error: 'Something went wrong',
    noData: 'Nothing here yet',
    manage: 'Manage →',
    open: 'Open →',
    serverWaking: 'Waking up the server…',
    serverWakingSubtitle: 'Free hosting sleeps after inactivity. Ready in ~30 s.',
  },
  auth: {
    login: 'Sign In',
    register: 'Create Account',
    email: 'Email address',
    password: 'Password',
    name: 'Full name',
    forgotPassword: 'Forgot password?',
    noAccount: "Don't have an account?",
    haveAccount: 'Already have an account?',
    signUp: 'Sign up',
    signIn: 'Sign in',
    orContinueWith: 'or continue with',
    continueWithGoogle: 'Continue with Google',
    tagline: 'Share the road. Split the cost.\nNobody profits.',
    disclaimer: 'Not a taxi service. No commission. Student project.',
    consentTitle: 'Quick note before you ride',
    consentBody:
      'RideColab is a cost-sharing app. Riders never earn a profit. By continuing you agree to our terms and the DPDP Act data policy.',
    consentAgree: 'I understand, continue',
  },
  tabs: {
    home: 'Home',
    activity: 'Activity',
    community: 'Community',
    savings: 'Savings',
    account: 'Account',
  },
  home: {
    findARide: 'Find a ride',
    offerARide: 'Offer a ride',
    rider: 'Rider',
    passenger: 'Passenger',
    whereToGo: 'Where are you going?',
    pickupPlaceholder: 'Your pickup point',
    destinationPlaceholder: 'Destination',
  },
  rides: {
    postTrip: 'Post Cost-Sharing Trip',
    seatsLeft: 'seats left',
    costCapLabel: 'Cost-share cap',
    cashAckTitle: 'Confirm cash settlement',
    cashAckSubtitle: 'No app payment — settle exact share directly in person.',
    womenOnly: 'Women Only',
    recurring: 'Recurring commute',
  },
  community: {
    title: 'Commuter Communities',
    joinOpen: 'Join Community',
    leave: 'Leave Community',
    ridesNeeded: 'Rides Needed Board',
    postNeed: 'Post Ride Need',
    inviteCode: 'Invite code',
  },
  savings: {
    title: 'Your Commute Impact',
    moneySaved: 'Money Saved',
    co2Avoided: 'CO₂ Avoided',
    tripsShared: 'Trips Shared',
    monthlyTrend: 'Monthly Breakdown',
  },
  safety: {
    sosButton: 'SOS Emergency',
    shareLiveLink: 'Share Live Trip',
    deviationAlert: 'Route deviation detected',
    longStopAlert: 'Unplanned stop detected',
  },
  privacy: {
    title: 'Privacy, Data & Legal',
    rowLabel: '🔒 Privacy, Data & Legal',
    legalHeading: 'Maharashtra Aggregator Rules 2026',
    legalBody:
      'RideColab operates strictly as a non-commercial student cost-sharing utility. Fares are capped server-side at calculated fuel/EV wear cost, zero platform commission is charged, and cash/in-person settlement happens directly between commuters.',
    dpdpHeading: 'DPDP Act 2023 Data Protection',
    bulletMinimal: 'Data minimization: we store only your profile, vehicle specs, and trip route coordinates.',
    bulletEphemeralGps: 'Ephemeral live GPS: location breadcrumbs are purged automatically after each trip.',
    bulletNoMoney: 'Zero payment handling: no UPI tokens, cards, or wallet balances are collected.',
    bulletRights: 'Right to Access & Erasure: export or permanently erase your account at any time below.',
    exportTitle: 'Export My Data (JSON)',
    exportDesc:
      'Download a complete machine-readable JSON archive of your profile, vehicles, trips, bookings, ratings, savings, and saved places.',
    exportCta: '📦 Export My Data (JSON)',
    deleteTitle: 'Delete My Account',
    deleteDesc:
      'Deactivate and anonymize your account, revoke active sessions, and purge saved places, schedules, ride alerts, and notifications.',
    deleteCta: '🗑️ Permanently Delete Account',
    deleteConfirmBody:
      'Are you sure? This permanently erases your saved places, schedules, alerts, and notifications and logs you out.',
  },
  account: {
    title: 'Account',
    darkMode: '🌙 Dark mode',
    language: '🌐 Language',
    selectLanguage: 'Select App Language',
    savedPlaces: '⭐ Saved Places & Schedules',
    pools: '🚘 Buddy Carpool Pools',
    myVehicles: '🚗 My Vehicles',
    emergencyContacts: '🆘 Emergency contacts',
    signOut: 'Sign out',
    signOutConfirm: 'Are you sure you want to sign out?',
    version: '📋 Version',
    legal: '⚖️ Legal note',
    legalShort: 'Not a taxi service',
    trustScore: 'Trust score',
  },
};

const hi: typeof en = {
  common: {
    loading: 'लोड हो रहा है…',
    retry: 'पुनः प्रयास करें',
    cancel: 'रद्द करें',
    save: 'सहेजें',
    done: 'हो गया',
    next: 'अगला',
    back: 'पीछे',
    error: 'कुछ गलत हो गया',
    noData: 'अभी कुछ नहीं है',
    manage: 'प्रबंधित करें →',
    open: 'खोलें →',
    serverWaking: 'सर्वर जाग रहा है…',
    serverWakingSubtitle: 'फ्री होस्टिंग निष्क्रियता के बाद सो जाती है। ~30 सेकंड में तैयार।',
  },
  auth: {
    login: 'साइन इन करें',
    register: 'खाता बनाएं',
    email: 'ईमेल पता',
    password: 'पासवर्ड',
    name: 'पूरा नाम',
    forgotPassword: 'पासवर्ड भूल गए?',
    noAccount: 'खाता नहीं है?',
    haveAccount: 'पहले से खाता है?',
    signUp: 'साइन अप',
    signIn: 'साइन इन',
    orContinueWith: 'या इससे जारी रखें',
    continueWithGoogle: 'Google से जारी रखें',
    tagline: 'सड़क साझा करें। लागत बाँटें।\nकोई मुनाफा नहीं।',
    disclaimer: 'टैक्सी सेवा नहीं। कोई कमीशन नहीं। छात्र परियोजना।',
    consentTitle: 'सवारी से पहले एक नोट',
    consentBody:
      'RideColab एक लागत-साझाकरण ऐप है। राइडर कभी लाभ नहीं कमाते। जारी रखकर आप हमारी शर्तों और DPDP अधिनियम डेटा नीति से सहमत होते हैं।',
    consentAgree: 'मैं समझता हूँ, जारी रखें',
  },
  tabs: {
    home: 'होम',
    activity: 'गतिविधि',
    community: 'समुदाय',
    savings: 'बचत',
    account: 'खाता',
  },
  home: {
    findARide: 'राइड खोजें',
    offerARide: 'राइड दें',
    rider: 'राइडर',
    passenger: 'यात्री',
    whereToGo: 'आप कहाँ जा रहे हैं?',
    pickupPlaceholder: 'आपका पिकअप पॉइंट',
    destinationPlaceholder: 'गंतव्य',
  },
  rides: {
    postTrip: 'लागत-साझाकरण यात्रा पोस्ट करें',
    seatsLeft: 'सीटें शेष',
    costCapLabel: 'अधिकतम लागत हिस्सा',
    cashAckTitle: 'नकद निपटान की पुष्टि करें',
    cashAckSubtitle: 'ऐप में कोई भुगतान नहीं — सवारी के बाद सीधे तय हिस्सा दें।',
    womenOnly: 'केवल महिलाएँ',
    recurring: 'नियमित आवागमन',
  },
  community: {
    title: 'यात्री समुदाय',
    joinOpen: 'समुदाय से जुड़ें',
    leave: 'समुदाय छोड़ें',
    ridesNeeded: 'राइड आवश्यकता बोर्ड',
    postNeed: 'राइड अनुरोध पोस्ट करें',
    inviteCode: 'आमंत्रण कोड',
  },
  savings: {
    title: 'आपका बचत प्रभाव',
    moneySaved: 'पैसे की बचत',
    co2Avoided: 'CO₂ की बचत',
    tripsShared: 'साझा यात्राएँ',
    monthlyTrend: 'मासिक विवरण',
  },
  safety: {
    sosButton: 'SOS आपातकाल',
    shareLiveLink: 'लाइव लोकेशन साझा करें',
    deviationAlert: 'मार्ग परिवर्तन का पता चला',
    longStopAlert: 'अप्रत्याशित ठहराव का पता चला',
  },
  privacy: {
    title: 'गोपनीयता, डेटा और कानूनी जानकारी',
    rowLabel: '🔒 गोपनीयता, डेटा और कानूनी जानकारी',
    legalHeading: 'महाराष्ट्र एग्रीगेटर नियम 2026',
    legalBody:
      'RideColab पूरी तरह से गैर-व्यावसायिक छात्र लागत-साझाकरण सेवा है। किराया सर्वर पर ईंधन/EV लागत तक सीमित है, कोई कमीशन नहीं लिया जाता, और नकद निपटान सीधे यात्रियों के बीच होता है।',
    dpdpHeading: 'DPDP अधिनियम 2023 डेटा सुरक्षा',
    bulletMinimal: 'न्यूनतम डेटा: हम केवल आपकी प्रोफ़ाइल, वाहन विवरण और यात्रा मार्ग संग्रहीत करते हैं।',
    bulletEphemeralGps: 'अस्थायी लाइव GPS: यात्रा समाप्त होने के बाद लाइव लोकेशन अपने आप मिटा दी जाती है।',
    bulletNoMoney: 'शून्य धन प्रबंधन: कोई UPI, कार्ड या वॉलेट जानकारी एकत्र नहीं की जाती।',
    bulletRights: 'डेटा निर्यात और हटाने का अधिकार: नीचे से कभी भी अपना डेटा डाउनलोड या खाता हटाएँ।',
    exportTitle: 'मेरा डेटा निर्यात करें (JSON)',
    exportDesc:
      'अपनी प्रोफ़ाइल, वाहन, यात्राएँ, बुकिंग, रेटिंग और बचत का पूरा JSON आर्काइव डाउनलोड करें।',
    exportCta: '📦 मेरा डेटा निर्यात करें (JSON)',
    deleteTitle: 'मेरा खाता हटाएँ',
    deleteDesc:
      'अपना खाता निष्क्रिय और गुमनाम करें, सत्र समाप्त करें और सहेजे गए स्थान, शेड्यूल व अलर्ट हटाएँ।',
    deleteCta: '🗑️ खाता स्थायी रूप से हटाएँ',
    deleteConfirmBody:
      'क्या आप सुनिश्चित हैं? इससे आपके सहेजे गए स्थान, शेड्यूल, अलर्ट और सूचनाएँ स्थायी रूप से हट जाएँगी।',
  },
  account: {
    title: 'खाता',
    darkMode: '🌙 डार्क मोड',
    language: '🌐 भाषा',
    selectLanguage: 'ऐप की भाषा चुनें',
    savedPlaces: '⭐ सहेजे गए स्थान और शेड्यूल',
    pools: '🚘 नियमित कारपूल समूह',
    myVehicles: '🚗 मेरे वाहन',
    emergencyContacts: '🆘 आपातकालीन संपर्क',
    signOut: 'साइन आउट',
    signOutConfirm: 'क्या आप वाकई साइन आउट करना चाहते हैं?',
    version: '📋 संस्करण',
    legal: '⚖️ कानूनी नोट',
    legalShort: 'टैक्सी सेवा नहीं',
    trustScore: 'विश्वास स्कोर',
  },
};

const mr: typeof en = {
  common: {
    loading: 'लोड होत आहे…',
    retry: 'पुन्हा प्रयत्न करा',
    cancel: 'रद्द करा',
    save: 'जतन करा',
    done: 'झाले',
    next: 'पुढे',
    back: 'मागे',
    error: 'काहीतरी चूक झाली',
    noData: 'आता काहीच नाही',
    manage: 'व्यवस्थापन →',
    open: 'उघडा →',
    serverWaking: 'सर्व्हर जागा होत आहे…',
    serverWakingSubtitle: 'फ्री होस्टिंग निष्क्रियतेनंतर झोपते. ~30 से. मध्ये तयार.',
  },
  auth: {
    login: 'साइन इन करा',
    register: 'खाते तयार करा',
    email: 'ईमेल पत्ता',
    password: 'पासवर्ड',
    name: 'पूर्ण नाव',
    forgotPassword: 'पासवर्ड विसरलात?',
    noAccount: 'खाते नाही?',
    haveAccount: 'आधीच खाते आहे?',
    signUp: 'साइन अप',
    signIn: 'साइन इन',
    orContinueWith: 'किंवा यासह सुरू ठेवा',
    continueWithGoogle: 'Google सह सुरू ठेवा',
    tagline: 'रस्ता सामायिक करा. खर्च वाटा.\nकोणाचाही नफा नाही.',
    disclaimer: 'टॅक्सी सेवा नाही. कोणताही कमिशन नाही. विद्यार्थी प्रकल्प.',
    consentTitle: 'राइड करण्यापूर्वी एक टीप',
    consentBody:
      'RideColab हे खर्च-सामायिकरण ॲप आहे. राइडर कधीही नफा कमवत नाहीत. सुरू ठेवून तुम्ही आमच्या अटी आणि DPDP कायदा डेटा धोरणाशी सहमत आहात.',
    consentAgree: 'मला समजते, सुरू ठेवा',
  },
  tabs: {
    home: 'होम',
    activity: 'क्रियाकलाप',
    community: 'समुदाय',
    savings: 'बचत',
    account: 'खाते',
  },
  home: {
    findARide: 'राइड शोधा',
    offerARide: 'राइड द्या',
    rider: 'राइडर',
    passenger: 'प्रवासी',
    whereToGo: 'तुम्ही कुठे जात आहात?',
    pickupPlaceholder: 'तुमचा पिकअप पॉइंट',
    destinationPlaceholder: 'गंतव्य',
  },
  rides: {
    postTrip: 'खर्च-सामायिकरण राइड पोस्ट करा',
    seatsLeft: 'जागा शिल्लक',
    costCapLabel: 'कमाल खर्च हिस्सा',
    cashAckTitle: 'रोख पेमेंटची पुष्टी करा',
    cashAckSubtitle: 'ॲपमध्ये पैसे नाहीत — राइडनंतर थेट ठरलेला हिस्सा द्या.',
    womenOnly: 'फक्त महिलांसाठी',
    recurring: 'नियमित प्रवास',
  },
  community: {
    title: 'प्रवासी समुदाय',
    joinOpen: 'समुदायात सामील व्हा',
    leave: 'समुदाय सोडा',
    ridesNeeded: 'राइड आवश्यकता बोर्ड',
    postNeed: 'राइड विनंती पोस्ट करा',
    inviteCode: 'निमंत्रण कोड',
  },
  savings: {
    title: 'तुमची प्रवास बचत',
    moneySaved: 'पैसे बचत',
    co2Avoided: 'CO₂ बचत',
    tripsShared: 'शेअर केलेल्या राइड्स',
    monthlyTrend: 'मासिक तपशील',
  },
  safety: {
    sosButton: 'SOS आणीबाणी',
    shareLiveLink: 'लाइव्ह लोकेशन शेअर करा',
    deviationAlert: 'मार्गात बदल आढळला',
    longStopAlert: 'अपेक्षित नसलेला थांबा आढळला',
  },
  privacy: {
    title: 'गोपनीयता, डेटा आणि कायदेशीर माहिती',
    rowLabel: '🔒 गोपनीयता, डेटा आणि कायदेशीर माहिती',
    legalHeading: 'महाराष्ट्र एग्रीगेटर नियम 2026',
    legalBody:
      'RideColab हे पूर्णपणे गैर-व्यावसायिक विद्यार्थी खर्च-सामायिकरण ॲप आहे. भाडे सर्व्हरवर इंधन/EV खर्चापुरते मर्यादित आहे, कोणताही कमिशन नाही, आणि रोख देवाणघेवाण थेट प्रवाशांमध्ये होते.',
    dpdpHeading: 'DPDP कायदा 2023 डेटा संरक्षण',
    bulletMinimal: 'किमान डेटा: आम्ही फक्त तुमची प्रोफाइल, वाहन माहिती आणि प्रवास मार्ग साठवतो.',
    bulletEphemeralGps: 'तात्पुरते लाइव्ह GPS: प्रवास संपल्यानंतर लाइव्ह लोकेशन आपोआप हटवले जाते.',
    bulletNoMoney: 'शून्य आर्थिक व्यवहार: कोणतेही UPI, कार्ड किंवा वॉलेट तपशील घेतले जात नाहीत.',
    bulletRights: 'डेटा निर्यात आणि हटवण्याचा अधिकार: खालील बटणावरून तुमचा डेटा डाउनलोड करा किंवा खाते हटवा.',
    exportTitle: 'माझा डेटा निर्यात करा (JSON)',
    exportDesc:
      'तुमची प्रोफाइल, वाहने, प्रवास, बुकिंग, रेटिंग आणि बचतीचा संपूर्ण JSON संग्रह डाउनलोड करा.',
    exportCta: '📦 माझा डेटा निर्यात करा (JSON)',
    deleteTitle: 'माझे खाते हटवा',
    deleteDesc:
      'तुमचे खाते निष्क्रिय व अनामिक करा, सक्रिय सत्रे बंद करा आणि जतन केलेली ठिकाणे, वेळापत्रक व सूचना हटवा.',
    deleteCta: '🗑️ खाते कायमचे हटवा',
    deleteConfirmBody:
      'तुम्हाला खात्री आहे का? यामुळे तुमची जतन केलेली ठिकाणे, वेळापत्रक, अलर्ट आणि सूचना कायमच्या हटवल्या जातील.',
  },
  account: {
    title: 'खाते',
    darkMode: '🌙 डार्क मोड',
    language: '🌐 भाषा',
    selectLanguage: 'ॲपची भाषा निवडा',
    savedPlaces: '⭐ जतन केलेली ठिकाणे आणि वेळापत्रक',
    pools: '🚘 नियमित कारपूल गट',
    myVehicles: '🚗 माझी वाहने',
    emergencyContacts: '🆘 आणीबाणी संपर्क',
    signOut: 'साइन आउट',
    signOutConfirm: 'तुम्हाला खात्री आहे की साइन आउट करायचे आहे?',
    version: '📋 आवृत्ती',
    legal: '⚖️ कायदेशीर टीप',
    legalShort: 'टॅक्सी सेवा नाही',
    trustScore: 'विश्वास स्कोर',
  },
};

const deviceLang = Localization.getLocales()[0]?.languageCode;
const initialLang: SupportedLanguage =
  deviceLang === 'hi' || deviceLang === 'mr' ? deviceLang : 'en';

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi }, mr: { translation: mr } },
  lng: initialLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export async function hydrateLanguage(): Promise<SupportedLanguage> {
  try {
    const saved = await SecureStore.getItemAsync(LANG_KEY);
    if (saved === 'en' || saved === 'hi' || saved === 'mr') {
      await i18n.changeLanguage(saved);
      return saved;
    }
  } catch {
    // ignore SecureStore errors
  }
  return (i18n.language as SupportedLanguage) || 'en';
}

export async function setAppLanguage(lang: SupportedLanguage): Promise<void> {
  await i18n.changeLanguage(lang);
  try {
    await SecureStore.setItemAsync(LANG_KEY, lang);
  } catch {
    // ignore SecureStore errors
  }
}

export default i18n;
export { useTranslation } from 'react-i18next';

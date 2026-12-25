/* Accounts. While `firebase` is null, Tuned offers no accounts and works as before. README.md, "Accounts", has the steps.
   These values identify the project and are public by design; firestore.rules is what protects the data. */
window.TUNED_ACCOUNTS = {
  firebase: null,          // { apiKey: '...', authDomain: '...', projectId: '...', appId: '...' }
  region: '',              // where the database is, for the privacy notice, such as 'London, United Kingdom'
  contact: ''              // how people can reach whoever runs this site, for the privacy notice: an email or web address
};

const FIREBASE_VERSION = "10.14.1";

let firebasePromise;

export async function getFirebase() {
  if (!firebasePromise) {
    firebasePromise = (async () => {
      let config;
      try {
        const response = await fetch("firebase-config.json", { cache: "no-store" });
        if (!response.ok) throw new Error("Firebase config is missing.");
        config = await response.json();
      } catch (error) {
        throw new Error(
          "Firebase configuration is not available. Copy firebase-config.example.json to firebase-config.json and add your Firebase web app settings."
        );
      }

      const [
        { initializeApp },
        { getAuth, setPersistence, browserLocalPersistence },
        { getFirestore },
        { getFunctions },
      ] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-auth.js`),
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-firestore.js`),
        import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-functions.js`),
      ]);

      const app = initializeApp(config);
      const auth = getAuth(app);
      const db = getFirestore(app);
      const functions = getFunctions(app, "us-central1");
      await setPersistence(auth, browserLocalPersistence);
      return { app, auth, db, functions };
    })();
  }
  return firebasePromise;
}

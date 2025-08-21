import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  onSnapshot,
  query,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

/* -------------------------
   Firebase Init
------------------------- */
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const reportsCol = collection(db, "reports");

/* -------------------------
   Map (Leaflet)
------------------------- */
const map = L.map("map", { zoomControl: false, tap: true }).setView(
  [42.67, 21.17], // Default center
  9
);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://openstreetmap.org">OpenStreetMap</a>',
}).addTo(map);

// Kosovo bounds (for validation in "Locate Me")
const kosovoBounds = L.latLngBounds([41.85, 20.03], [43.27, 21.78]);

// Dog icon
const dogIcon = L.divIcon({
  className: "dog-icon",
  html: "🐕",
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

/* -------------------------
   UI Elements
------------------------- */
const fab = document.getElementById("fab");
const toast = document.getElementById("toast");
const locateBtn = document.getElementById("locateBtn");

/* -------------------------
   State
------------------------- */
let meMarker = null;
let meCircle = null;

/* -------------------------
   Helpers
------------------------- */
function showToast(text, ms = 1800) {
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), ms);
}

/* -------------------------
   + Button → Drop Draggable Pin
------------------------- */
fab.onclick = () => {
  const center = map.getCenter();

  // Drop a draggable marker
  const newMarker = L.marker(center, {
    icon: dogIcon,
    draggable: true,
  }).addTo(map);

  showToast("Move the pin, then tap it to add details");

  // When marker is clicked → open note + radius popup
  newMarker.on("click", () => {
    const popupContent = document.createElement("div");
    popupContent.innerHTML = `
      <label style="display:block;margin-bottom:6px;font-weight:bold;">
        What is up with this dog?
      </label>
      <textarea id="dogNote" rows="3" style="width:100%;margin-bottom:8px;"></textarea>

      <label style="display:block;margin-top:8px;font-weight:bold;">
        Range (meters)
      </label>
      <input type="range" id="dogRange" min="100" max="1000" step="100" value="200" style="width:100%;">
      <div style="font-size:14px;margin-bottom:8px;">
        <span id="rangeValue">200</span> m
      </div>

      <button id="saveDogBtn" style="
        margin-top:6px;
        padding:8px 14px;
        border:none;
        border-radius:6px;
        background:#111;
        color:#fff;
        cursor:pointer;
        width:100%;
      ">Save</button>
    `;

    newMarker.bindPopup(popupContent).openPopup();

    setTimeout(() => {
      const saveBtn = document.getElementById("saveDogBtn");
      const noteInput = document.getElementById("dogNote");
      const rangeInput = document.getElementById("dogRange");
      const rangeValue = document.getElementById("rangeValue");

      // live update range text
      if (rangeInput && rangeValue) {
        rangeInput.addEventListener("input", () => {
          rangeValue.textContent = rangeInput.value;
        });
      }

      if (saveBtn) {
        saveBtn.onclick = async () => {
          const note = noteInput.value.trim();
          const pos = newMarker.getLatLng();
          const radius = parseInt(rangeInput.value, 10) || 200;

          await addDoc(reportsCol, {
            lat: pos.lat,
            lng: pos.lng,
            note,
            radius,
            createdAt: serverTimestamp(),
          });

          newMarker.closePopup();
          showToast("Meldung erstellt!");
        };
      }
    }, 100);
  });
};

/* -------------------------
   Locate Me (➤ button) with Kosovo check + sad.png popup
------------------------- */
if (locateBtn) {
  locateBtn.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      showToast("Geolocation not available");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const hereLatLng = L.latLng(latitude, longitude);

        // If outside Kosovo -> show sad popup and bail
        if (!kosovoBounds.contains(hereLatLng)) {
          map.setView(hereLatLng, 12, { animate: true });
          L.popup({ closeButton: true, autoPan: true })
            .setLatLng(hereLatLng)
            .setContent(
              `
              <div style="text-align:center;max-width:220px">
                <img src="sad.png" alt="Sad dog" style="max-width:120px;max-height:120px;display:block;margin:0 auto 8px;border-radius:8px;">
                <div style="font-weight:600;margin-bottom:4px;">Wuffff 🐶</div>
                <div>Sorry, you can only take care of dogs in Kosove.</div>
              </div>
            `
            )
            .openOn(map);
          return;
        }

        // Inside Kosovo → normal locate UX
        map.setView(hereLatLng, Math.max(map.getZoom(), 16), { animate: true });

        // Show current location dot + accuracy circle
        if (meMarker) map.removeLayer(meMarker);
        if (meCircle) map.removeLayer(meCircle);

        meMarker = L.circleMarker(hereLatLng, {
          radius: 6,
          weight: 2,
          opacity: 1,
          fillOpacity: 1,
        })
          .addTo(map)
          .bindPopup("You are here");

        meCircle = L.circle(hereLatLng, { radius: accuracy }).addTo(map);

        showToast("Location found");
      },
      (err) => {
        console.error(err);
        showToast("Location request denied");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

/* -------------------------
   Realtime Pins
------------------------- */
onSnapshot(query(reportsCol), (snap) => {
  snap.docChanges().forEach((change) => {
    if (change.type === "added") {
      const d = change.doc.data();
      if (typeof d.lat !== "number" || typeof d.lng !== "number") return;

      // Marker
      const m = L.marker([d.lat, d.lng], { icon: dogIcon })
        .addTo(map)
        .bindPopup(d.note ? String(d.note).slice(0, 200) : "Gemeldet");

      // Circle if radius exists
      if (d.radius && typeof d.radius === "number") {
        L.circle([d.lat, d.lng], {
          radius: d.radius,
          color: "#ff6600",
          weight: 1,
          fillOpacity: 0.1,
        }).addTo(map);
      }
    }
  });
});

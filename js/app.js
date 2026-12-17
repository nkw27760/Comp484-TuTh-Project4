// CSUN Location Quiz
// Loads Google Maps, manages five rounds, scores map guesses, and stores a
// high score in the browser's local storage. Web Audio API tones provide
// separate feedback for correct and incorrect guesses.

(() => {
  "use strict";

  const TOTAL_ROUNDS = 5;
  const MAP_CENTER = { lat: 34.2392, lng: -118.5281 };
  const MAP_ZOOM = 16;
  const ANSWER_PAUSE_MS = 1800;
  const HIGH_SCORE_KEY = "csunLocationQuizHighScore";
  const API_KEY_PLACEHOLDER = "PASTE_YOUR_GOOGLE_MAPS_API_KEY_HERE";

  const elements = {
    map: document.querySelector("#map"),
    mapStatus: document.querySelector("#map-status"),
    setupMessage: document.querySelector("#setup-message"),
    startButton: document.querySelector("#start-button"),
    roundCount: document.querySelector("#round-count"),
    scoreCount: document.querySelector("#score-count"),
    timer: document.querySelector("#timer"),
    questionLabel: document.querySelector("#question-label"),
    questionPrompt: document.querySelector("#question-prompt"),
    mapInstruction: document.querySelector("#map-instruction"),
    soundToggle: document.querySelector("#sound-toggle"),
    feedback: document.querySelector("#feedback"),
    feedbackMark: document.querySelector("#feedback-mark"),
    feedbackText: document.querySelector("#feedback-text"),
    highScore: document.querySelector("#high-score"),
  };

  const game = {
    map: null,
    questions: [],
    roundIndex: 0,
    correctAnswers: 0,
    startTime: null,
    elapsedSeconds: 0,
    isRunning: false,
    answerPending: false,
    timerId: null,
    answerTimeoutId: null,
    overlays: [],
    audioContext: null,
    audioEnabled: true,
    audioUnavailable: false,
  };

  // Google Maps calls this global function after its script finishes loading.
  window.initMap = initializeMap;
  window.gm_authFailure = () => {
    elements.mapStatus.textContent = "Map authorization failed";
    showSetupMessage(
      "Google Maps rejected the API key. Check that the key is correct and that the Maps JavaScript API is enabled.",
      false,
    );
  };

  // Start by showing the saved score and checking which setup steps are done.
  renderHighScore();
  updateSetupStatus();
  loadGoogleMaps();

  elements.startButton.addEventListener("click", startGame);
  elements.soundToggle.addEventListener("click", toggleSound);
  syncSoundToggle();

  /** Load the Maps JavaScript API with the key from js/config.js. */
  function loadGoogleMaps() {
    const apiKey = window.APP_CONFIG?.googleMapsApiKey?.trim();

    if (!apiKey || apiKey === API_KEY_PLACEHOLDER) {
      elements.mapStatus.textContent = "API key needed";
      updateSetupStatus();
      return;
    }

    elements.mapStatus.textContent = "Loading map…";

    const script = document.createElement("script");
    script.src =
      "https://maps.googleapis.com/maps/api/js?key=" +
      encodeURIComponent(apiKey) +
      "&callback=initMap&v=weekly";
    script.async = true;
    script.defer = true;
    script.onerror = () => {
      elements.mapStatus.textContent = "Map could not load";
      showSetupMessage(
        "The Google Maps script could not load. Check your internet connection and API key setup.",
        false,
      );
    };
    document.head.appendChild(script);

    // A wrong key may load the script but prevent Google Maps from calling
    // the callback. Show a helpful message if the map has not appeared yet.
    window.setTimeout(() => {
      if (!game.map) {
        elements.mapStatus.textContent = "Map still loading";
      }
    }, 15000);
  }

  /** Create the campus map and turn off map movement and zoom controls. */
  function initializeMap() {
    // Remove the setup placeholder before Google Maps draws into this element.
    elements.map.replaceChildren();

    game.map = new google.maps.Map(elements.map, {
      center: MAP_CENTER,
      zoom: MAP_ZOOM,
      mapTypeId: "roadmap",
      disableDefaultUI: true,
      draggable: false,
      gestureHandling: "none",
      scrollwheel: false,
      disableDoubleClickZoom: true,
      keyboardShortcuts: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      zoomControl: false,
      clickableIcons: false,
    });

    // Double-clicks place guesses. Double-click zoom is separately disabled
    // in the options above, so the event remains available to the quiz.
    game.map.addListener("dblclick", (event) => {
      if (event.latLng) {
        handleGuess({ lat: event.latLng.lat(), lng: event.latLng.lng() });
      }
    });

    elements.mapStatus.textContent = "Map ready · movement disabled";
    updateSetupStatus();
  }

  /** Return setup issues before enabling the Start Quiz button. */
  function getSetupIssues() {
    const issues = [];
    const apiKey = window.APP_CONFIG?.googleMapsApiKey?.trim();
    const locations = Array.isArray(window.QUIZ_LOCATIONS)
      ? window.QUIZ_LOCATIONS
      : [];

    if (!apiKey || apiKey === API_KEY_PLACEHOLDER) {
      issues.push("Add your Google Maps API key in js/config.js.");
    }

    if (locations.length !== TOTAL_ROUNDS) {
      issues.push("The quiz must contain exactly five locations in js/locations.js.");
    }

    const incompleteLocations = locations.filter((location) => {
      const position = location?.position;
      return (
        !location?.name?.trim() ||
        !position ||
        !Number.isFinite(position.lat) ||
        !Number.isFinite(position.lng)
      );
    });

    if (incompleteLocations.length > 0) {
      issues.push("Complete every location name and coordinate in js/locations.js.");
    }

    return issues;
  }

  /** Show setup guidance and enable Start only when the map and locations work. */
  function updateSetupStatus() {
    const issues = getSetupIssues();
    const ready = Boolean(game.map) && issues.length === 0;

    elements.startButton.disabled = !ready;
    elements.setupMessage.classList.toggle("is-ready", ready);

    if (ready) {
      showSetupMessage("Setup complete. Start the five-round quiz when you’re ready.", true);
      return;
    }

    if (issues.length > 0) {
      showSetupMessage(issues.join(" "), false);
    } else if (!game.map) {
      showSetupMessage("The map is loading. Start will be available when it is ready.", false);
    }
  }

  function showSetupMessage(message, isReady) {
    elements.setupMessage.textContent = message;
    elements.setupMessage.classList.toggle("is-ready", isReady);
  }

  /** Begin a new shuffled round of five locations. */
  function startGame() {
    if (!game.map || getSetupIssues().length > 0) {
      updateSetupStatus();
      return;
    }

    stopTimers();
    clearAnswerOverlays();

    // Copy the list so shuffling does not change the source data.
    game.questions = shuffle([...window.QUIZ_LOCATIONS]);
    game.roundIndex = 0;
    game.correctAnswers = 0;
    game.elapsedSeconds = 0;
    game.startTime = Date.now();
    game.isRunning = true;
    game.answerPending = false;

    // A button click is a user gesture, so it can unlock browser audio.
    unlockAudio();

    elements.startButton.textContent = "Restart Quiz";
    elements.scoreCount.textContent = "0";
    elements.timer.textContent = "0:00";
    resetFeedback();

    game.timerId = window.setInterval(updateTimer, 250);
    showCurrentQuestion();
  }

  /** Display the current location without exposing its coordinates. */
  function showCurrentQuestion() {
    const location = game.questions[game.roundIndex];

    elements.roundCount.textContent = `${game.roundIndex + 1} / ${TOTAL_ROUNDS}`;
    elements.questionLabel.textContent = `LOCATION ${game.roundIndex + 1}`;
    elements.questionPrompt.textContent = `Find ${location.name}.`;
    elements.mapInstruction.textContent = "Double-click the map to place your guess.";
    elements.mapStatus.textContent = "Quiz in progress · movement disabled";
  }

  /** Score one map guess, show its answer area, and move to the next round. */
  function handleGuess(guess) {
    if (!game.isRunning || game.answerPending) {
      return;
    }

    const target = game.questions[game.roundIndex];
    const distanceMeters = getDistanceMeters(guess, target.position);
    const isCorrect = distanceMeters <= target.toleranceMeters;

    game.answerPending = true;
    if (isCorrect) {
      game.correctAnswers += 1;
      elements.scoreCount.textContent = String(game.correctAnswers);
    }

    drawAnswer(guess, target, isCorrect);
    showFeedback(target, distanceMeters, isCorrect);
    playAnswerSound(isCorrect);

    game.answerTimeoutId = window.setTimeout(() => {
      game.answerPending = false;
      game.roundIndex += 1;

      if (game.roundIndex >= TOTAL_ROUNDS) {
        finishGame();
      } else {
        showCurrentQuestion();
      }
    }, ANSWER_PAUSE_MS);
  }

  /** Draw a colored circle around the correct location and mark the guess. */
  function drawAnswer(guess, target, isCorrect) {
    const areaColor = isCorrect ? "#178c61" : "#c8102e";

    const area = new google.maps.Circle({
      map: game.map,
      center: target.position,
      radius: target.toleranceMeters,
      fillColor: areaColor,
      fillOpacity: 0.28,
      strokeColor: areaColor,
      strokeOpacity: 0.95,
      strokeWeight: 2,
      clickable: false,
    });

    const targetMarker = new google.maps.Marker({
      map: game.map,
      position: target.position,
      title: `Correct location: ${target.name}`,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 8,
        fillColor: areaColor,
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
      },
      zIndex: 2,
    });

    const guessMarker = new google.maps.Marker({
      map: game.map,
      position: guess,
      title: "Your guess",
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 7,
        fillColor: "#2677d8",
        fillOpacity: 1,
        strokeColor: "#ffffff",
        strokeWeight: 2,
      },
      zIndex: 3,
    });

    game.overlays.push(area, targetMarker, guessMarker);
  }

  function showFeedback(target, distanceMeters, isCorrect) {
    const roundedDistance = Math.round(distanceMeters);
    elements.feedback.classList.toggle("feedback-correct", isCorrect);
    elements.feedback.classList.toggle("feedback-incorrect", !isCorrect);
    elements.feedbackMark.textContent = isCorrect ? "✓" : "!";

    if (isCorrect) {
      elements.feedbackText.textContent =
        `Correct! You were ${roundedDistance} meters from ${target.name}. The correct area is shown in green.`;
    } else {
      elements.feedbackText.textContent =
        `Not quite. ${target.name} is ${roundedDistance} meters from your guess. Its correct area is shown in red.`;
    }
  }

  /** End the timer and save a new best score when appropriate. */
  function finishGame() {
    stopTimers();
    game.isRunning = false;
    game.answerPending = false;
    game.elapsedSeconds = Math.floor((Date.now() - game.startTime) / 1000);
    elements.timer.textContent = formatTime(game.elapsedSeconds);
    elements.roundCount.textContent = `${TOTAL_ROUNDS} / ${TOTAL_ROUNDS}`;
    elements.questionLabel.textContent = "QUIZ COMPLETE";
    elements.questionPrompt.textContent = `You got ${game.correctAnswers} out of ${TOTAL_ROUNDS} correct.`;
    elements.mapInstruction.textContent = "The map shows the answer areas from all five rounds.";
    elements.mapStatus.textContent = "Quiz complete · movement disabled";
    elements.startButton.textContent = "Play Again";

    const newBest = saveHighScore(game.correctAnswers, game.elapsedSeconds);
    renderHighScore();

    if (newBest) {
      elements.feedback.classList.add("feedback-correct");
      elements.feedback.classList.remove("feedback-incorrect");
      elements.feedbackMark.textContent = "★";
      elements.feedbackText.textContent =
        `New best score! You got ${game.correctAnswers} out of ${TOTAL_ROUNDS} in ${formatTime(game.elapsedSeconds)}.`;
    } else {
      elements.feedback.classList.remove("feedback-correct", "feedback-incorrect");
      elements.feedbackMark.textContent = "✓";
      elements.feedbackText.textContent =
        `Final score: ${game.correctAnswers} out of ${TOTAL_ROUNDS} in ${formatTime(game.elapsedSeconds)}.`;
    }
  }

  function updateTimer() {
    if (!game.isRunning || !game.startTime) {
      return;
    }

    game.elapsedSeconds = Math.floor((Date.now() - game.startTime) / 1000);
    elements.timer.textContent = formatTime(game.elapsedSeconds);
  }

  function formatTime(totalSeconds) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
  }

  /** Distance between two latitude/longitude pairs using the Haversine formula. */
  function getDistanceMeters(first, second) {
    const earthRadiusMeters = 6371000;
    const toRadians = (degrees) => (degrees * Math.PI) / 180;
    const latitudeDifference = toRadians(second.lat - first.lat);
    const longitudeDifference = toRadians(second.lng - first.lng);
    const firstLatitude = toRadians(first.lat);
    const secondLatitude = toRadians(second.lat);

    const haversine =
      Math.sin(latitudeDifference / 2) ** 2 +
      Math.cos(firstLatitude) *
        Math.cos(secondLatitude) *
        Math.sin(longitudeDifference / 2) ** 2;

    return 2 * earthRadiusMeters * Math.asin(Math.sqrt(haversine));
  }

  /** Fisher-Yates shuffle for a different question order on each game. */
  function shuffle(items) {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [items[index], items[randomIndex]] = [items[randomIndex], items[index]];
    }
    return items;
  }

  function stopTimers() {
    if (game.timerId !== null) {
      window.clearInterval(game.timerId);
      game.timerId = null;
    }

    if (game.answerTimeoutId !== null) {
      window.clearTimeout(game.answerTimeoutId);
      game.answerTimeoutId = null;
    }
  }

  function clearAnswerOverlays() {
    game.overlays.forEach((overlay) => overlay.setMap(null));
    game.overlays = [];
  }

  function resetFeedback() {
    elements.feedback.classList.remove("feedback-correct", "feedback-incorrect");
    elements.feedbackMark.textContent = "";
    elements.feedbackText.textContent = "Double-click the map to make your first guess.";
  }

  /** Toggle the synthesized audio cues without changing quiz behavior. */
  function toggleSound() {
    game.audioEnabled = !game.audioEnabled;
    if (game.audioEnabled) {
      unlockAudio();
    }
    syncSoundToggle();
  }

  function syncSoundToggle() {
    elements.soundToggle.textContent = game.audioUnavailable
      ? "Audio unavailable"
      : game.audioEnabled
        ? "Sound: On"
        : "Sound: Off";
    elements.soundToggle.setAttribute("aria-pressed", String(game.audioEnabled));
  }

  /** Create or resume the AudioContext after the user's button click. */
  function unlockAudio() {
    if (!game.audioEnabled) {
      return;
    }

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      game.audioEnabled = false;
      game.audioUnavailable = true;
      elements.soundToggle.disabled = true;
      syncSoundToggle();
      return;
    }

    try {
      if (!game.audioContext) {
        game.audioContext = new AudioContextClass();
      }
      if (game.audioContext.state === "suspended") {
        game.audioContext.resume().catch(() => {});
      }
    } catch {
      // The map quiz remains playable if the browser cannot create audio.
      game.audioEnabled = false;
      game.audioUnavailable = true;
      elements.soundToggle.disabled = true;
      syncSoundToggle();
    }
  }

  /** Play a short rising chime for correct answers and a lower tone for misses. */
  function playAnswerSound(isCorrect) {
    if (!game.audioEnabled || !game.audioContext) {
      return;
    }

    const audio = game.audioContext;
    const playTones = () => {
      if (!game.audioEnabled || audio.state !== "running") {
        return;
      }

      const frequencies = isCorrect ? [523.25, 659.25, 783.99] : [392, 293.66];
      const spacingSeconds = isCorrect ? 0.11 : 0.2;
      const toneLengthSeconds = 0.17;
      const volume = isCorrect ? 0.055 : 0.045;

      frequencies.forEach((frequency, index) => {
        const startTime = audio.currentTime + 0.01 + index * spacingSeconds;
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();

        oscillator.type = "triangle";
        oscillator.frequency.setValueAtTime(frequency, startTime);
        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.015);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          startTime + toneLengthSeconds,
        );

        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start(startTime);
        oscillator.stop(startTime + toneLengthSeconds);
      });
    };

    if (audio.state === "suspended") {
      audio.resume().then(playTones).catch(() => {});
    } else {
      playTones();
    }
  }

  function readHighScore() {
    try {
      const savedScore = window.localStorage.getItem(HIGH_SCORE_KEY);
      return savedScore ? JSON.parse(savedScore) : null;
    } catch {
      return null;
    }
  }

  /** Save when the score is higher, or equally high with a faster time. */
  function saveHighScore(correctAnswers, seconds) {
    const currentBest = readHighScore();
    const isBetter =
      !currentBest ||
      correctAnswers > currentBest.correctAnswers ||
      (correctAnswers === currentBest.correctAnswers && seconds < currentBest.seconds);

    if (!isBetter) {
      return false;
    }

    try {
      window.localStorage.setItem(
        HIGH_SCORE_KEY,
        JSON.stringify({ correctAnswers, seconds }),
      );
      return true;
    } catch {
      // The quiz still works when browser storage is unavailable.
      return false;
    }
  }

  function renderHighScore() {
    const best = readHighScore();

    if (!best) {
      elements.highScore.textContent = "No score yet";
      return;
    }

    elements.highScore.textContent =
      `${best.correctAnswers} / ${TOTAL_ROUNDS} · ${formatTime(best.seconds)}`;
  }
})();

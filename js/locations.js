// Five quiz targets. The first four are sample CSUN locations.
// The fifth is the instructor-assigned target from the attached campus map.
window.QUIZ_LOCATIONS = [
  {
    id: "university-library",
    name: "University Library",
    position: { lat: 34.2401028, lng: -118.5293279 },
    toleranceMeters: 60,
  },
  {
    id: "bayramian-hall",
    name: "Bayramian Hall",
    position: { lat: 34.24031, lng: -118.5308 },
    toleranceMeters: 60,
  },
  {
    id: "university-student-union",
    name: "University Student Union",
    position: { lat: 34.2401116, lng: -118.5262259 },
    // This location is close to the Sustainability Center, so use a smaller
    // radius to keep the two answers distinct.
    toleranceMeters: 32,
  },
  {
    id: "orange-grove",
    name: "Orange Grove",
    position: { lat: 34.23639, lng: -118.526142 },
    toleranceMeters: 90,
  },
  {
    id: "sustainability-center",
    name: "Sustainability Center",
    // CSUN campus map grid F4.
    position: { lat: 34.24079, lng: -118.52645 },
    toleranceMeters: 32,
    instructorTarget: true,
  },
];

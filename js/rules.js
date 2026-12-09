// Regeldata: klasser og arter fra SRD 5.2 (CC-BY-4.0), Jante-regler og Modellborger fra Oslo 2075.
export const ABILITIES = [
  { id: "STR", name: "Strength" },
  { id: "DEX", name: "Dexterity" },
  { id: "CON", name: "Constitution" },
  { id: "INT", name: "Intelligence" },
  { id: "WIS", name: "Wisdom" },
  { id: "CHA", name: "Charisma" },
];

export const SKILLS = [
  ["Acrobatics", "DEX"], ["Animal Handling", "WIS"], ["Arcana", "INT"], ["Athletics", "STR"],
  ["Deception", "CHA"], ["History", "INT"], ["Insight", "WIS"], ["Intimidation", "CHA"],
  ["Investigation", "INT"], ["Medicine", "WIS"], ["Nature", "INT"], ["Perception", "WIS"],
  ["Performance", "CHA"], ["Persuasion", "CHA"], ["Religion", "INT"], ["Sleight of Hand", "DEX"],
  ["Stealth", "DEX"], ["Survival", "WIS"],
].map(([name, ab]) => ({ name, ab }));

const ALL_SKILLS = SKILLS.map((s) => s.name);

export const CLASSES = [
  { id: "Barbarian", die: 12, saves: ["STR", "CON"], pick: 2, skills: ["Animal Handling", "Athletics", "Intimidation", "Nature", "Perception", "Survival"], srd: "Path of the Berserker" },
  { id: "Bard", die: 8, saves: ["DEX", "CHA"], pick: 3, skills: ALL_SKILLS, srd: "College of Lore" },
  { id: "Cleric", die: 8, saves: ["WIS", "CHA"], pick: 2, skills: ["History", "Insight", "Medicine", "Persuasion", "Religion"], srd: "Life Domain" },
  { id: "Druid", die: 8, saves: ["INT", "WIS"], pick: 2, skills: ["Animal Handling", "Arcana", "Insight", "Medicine", "Nature", "Perception", "Religion", "Survival"], srd: "Circle of the Land" },
  { id: "Fighter", die: 10, saves: ["STR", "CON"], pick: 2, skills: ["Acrobatics", "Animal Handling", "Athletics", "History", "Insight", "Intimidation", "Perception", "Persuasion", "Survival"], srd: "Champion" },
  { id: "Monk", die: 8, saves: ["STR", "DEX"], pick: 2, skills: ["Acrobatics", "Athletics", "History", "Insight", "Religion", "Stealth"], srd: "Warrior of the Open Hand" },
  { id: "Paladin", die: 10, saves: ["WIS", "CHA"], pick: 2, skills: ["Athletics", "Insight", "Intimidation", "Medicine", "Persuasion", "Religion"], srd: "Oath of Devotion" },
  { id: "Ranger", die: 10, saves: ["STR", "DEX"], pick: 3, skills: ["Animal Handling", "Athletics", "Insight", "Investigation", "Nature", "Perception", "Stealth", "Survival"], srd: "Hunter" },
  { id: "Rogue", die: 8, saves: ["DEX", "INT"], pick: 4, skills: ["Acrobatics", "Athletics", "Deception", "Insight", "Intimidation", "Investigation", "Perception", "Persuasion", "Sleight of Hand", "Stealth"], srd: "Thief" },
  { id: "Sorcerer", die: 6, saves: ["CON", "CHA"], pick: 2, skills: ["Arcana", "Deception", "Insight", "Intimidation", "Persuasion", "Religion"], srd: "Draconic Sorcery" },
  { id: "Warlock", die: 8, saves: ["WIS", "CHA"], pick: 2, skills: ["Arcana", "Deception", "History", "Intimidation", "Investigation", "Nature", "Religion"], srd: "Fiend Patron" },
  { id: "Wizard", die: 6, saves: ["INT", "WIS"], pick: 2, skills: ["Arcana", "History", "Insight", "Investigation", "Medicine", "Nature", "Religion"], srd: "Evoker" },
];

// Artene. Navn på egenskaper fra SRD 5.2; korte beskrivelser er våre egne.
export const SPECIES = [
  { id: "Aasimar", name: "Modellborger (Aasimar)", sizes: ["Medium", "Small"], speed: 30, dv: 60, visible: false, oslo: true },
  { id: "Dragonborn", name: "Ormeham (Dragonborn)", sizes: ["Medium"], speed: 30, dv: 60, visible: true,
    traits: ["Draconic Ancestry: velg skadetype for protesen", "Breath Weapon: det innebygde våpenet", "Damage Resistance mot skadetypen", "Draconic Flight fra nivå 5: sammenfoldede protesevinger"] },
  { id: "Dwarf", name: "Sjaktfolk (Dwarf)", sizes: ["Medium"], speed: 30, dv: 120, visible: false, hpPerLevel: 1,
    traits: ["Dwarven Resilience: tåler gift", "Dwarven Toughness: +1 HP per nivå (regnet med)", "Stonecunning: vibrasjonssensorer i hender og føtter"] },
  { id: "Elf", name: "Evigunge (Elf)", sizes: ["Medium"], speed: 30, dv: 60, visible: false,
    traits: ["Elven Lineage: designerpakke (natt, studie eller friluft)", "Fey Ancestry: Støvet har vanskelig for å nå inn", "Keen Senses", "Trance: trenger knapt søvn"] },
  { id: "Gnome", name: "Forsøksbarn (Gnome)", sizes: ["Small"], speed: 30, dv: 60, visible: false,
    traits: ["Gnomish Cunning: fordel på Int-, Wis- og Cha-saving throws", "Gnomish Lineage: små Støv-grensesnitt"] },
  { id: "Goliath", name: "Riggfolk (Goliath)", sizes: ["Medium"], speed: 35, dv: 0, visible: true,
    traits: ["Giant Ancestry: arbeidsprotese fra plattformene", "Large Form fra nivå 5: hydraulikk som foldes ut", "Powerful Build"] },
  { id: "Halfling", name: "Kapselfolk (Halfling)", sizes: ["Small"], speed: 30, dv: 0, visible: false,
    traits: ["Brave", "Halfling Nimbleness", "Luck", "Naturally Stealthy"] },
  { id: "Human", name: "Uredigert (Human)", sizes: ["Medium", "Small"], speed: 30, dv: 0, visible: false, extraSkill: true, extraFeat: true,
    traits: ["Resourceful: Heroic Inspiration etter en long rest", "Skillful: én ferdighet til", "Versatile: én origin-feat til"] },
  { id: "Orc", name: "Bærer (Orc)", sizes: ["Medium"], speed: 30, dv: 120, visible: true,
    traits: ["Adrenaline Rush", "Relentless Endurance: gir seg ikke"] },
  { id: "Tiefling", name: "Glitchbarn (Tiefling)", sizes: ["Medium", "Small"], speed: 30, dv: 60, visible: true,
    traits: ["Fiendish Legacy: hvilken redigering som gikk galt", "Otherworldly Presence"] },
];

export const JANTE = [
  { min: 0, max: 2, band: "flat", name: "Flat", effect: "Systemet stoler på deg. Fordel på kast mot Fondets funksjonærer og automatiske systemer.", travel: "Hele Norge" },
  { min: 3, max: 5, band: "lagt", name: "Lagt merke til", effect: "Betalinger henger, reklame følger etter deg. Ulempe på kast for å bruke tjenester Fondet styrer.", travel: "Bare Oslo-regionen" },
  { min: 6, max: 8, band: "flagget", name: "Flagget", effect: "Dører og trikker låser seg for deg, prisene dobles, håndhevere dukker opp som tilfeldige møter.", travel: "Bare egen bydel" },
  { min: 9, max: 9, band: "rod", name: "Rød", effect: "Siste advarsel. Et troll blir sendt for å hente deg inn.", travel: "Et troll venter på neste stasjon" },
  { min: 10, max: 10, band: "slettet", name: "Slettet", effect: "BankID trukket tilbake. Du er en av de usynlige.", travel: "Ingen BankID, ingen billett" },
];

export const JANTE_CAUSES = [
  { delta: 1, label: "Dramatisk handling i offentligheten" },
  { delta: 2, label: "Det spredte seg" },
  { delta: 2, label: "Skjøt i offentligheten" },
  { delta: 2, label: "Politisk handling" },
  { delta: 1, label: "Spiket et kast" },
  { delta: 1, label: "Steg uten grunn" },
  { delta: -1, label: "Flatlinet en uke" },
  { delta: -1, label: "Offentlig dugnad" },
  { delta: -1, label: "Oppfølgingskurs hos NAV" },
];

export const ASI_LEVELS = [4, 8, 12, 16];
export const SUBCLASS_LEVEL = 3;
export const START_LEVEL = 2;
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const SRD_URL = "https://www.dndbeyond.com/srd";

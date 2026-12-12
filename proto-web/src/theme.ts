import type { MapTheme } from './types';

export type ThemeId = MapTheme;

export interface TurretVisualTheme {
  shortName: string;
  fullName: string;
  upgrades: [string, string];
  color: number;
}

export interface EnemyVisualTheme {
  name: string;
  color: number;
}

export interface TheaterTheme {
  id: ThemeId;
  spaceBg: number;
  boardBg: number;
  gridColor: number;
  borderColor: number;
  panelBg: number;
  slotBg: number;
  routeDotColor: number;
  routePulseColor: number;
  spawnLabel: string;
  objectiveLabel: string;
  bossTitle: string;
  victoryTitle: string;
  defeatTitle: string;
  helpText: string;
  obstacleLabel: string;
  wallLabel?: string;
  boostLabel?: string;
  roleTags?: Record<string, string>;
  turrets: Record<string, TurretVisualTheme>;
  enemies: Record<string, EnemyVisualTheme>;
  waveNames: Record<number, string>;
}

const SPACE_THEME: TheaterTheme = {
  id: 'space',
  spaceBg: 0x081321,
  boardBg: 0x0b1a2d,
  gridColor: 0x20354b,
  borderColor: 0xc5e4ed,
  panelBg: 0x0d2036,
  slotBg: 0x13304c,
  routeDotColor: 0xc5e4ed,
  routePulseColor: 0x7ac7d9,
  spawnLabel: 'INCOMING',
  objectiveLabel: 'EARTH',
  bossTitle: 'DREADNOUGHT',
  victoryTitle: 'EARTH IS SAFE',
  defeatTitle: 'EARTH LOST',
  helpText:
    'Drag a turret from YOUR dock onto the grid (touch: ghost floats above finger). ' +
    'Tap a placed turret for radial Upgrade / Priority / Sell. ' +
    'Drag or flick ◆ credits to share with teammates. Start paused: plan, then Launch wave.',
  obstacleLabel: 'Asteroid',
  roleTags: {
    pulse: 'PULSE',
    plasma: 'PLASMA',
    stasis: 'SLOW',
    railgun: 'RAIL',
    swarm: 'SWARM',
  },
  turrets: {
    pulse: { shortName: 'Pulse', fullName: 'Pulse Laser', upgrades: ['Twin barrels', 'Overcharged beam'], color: 0x4cd9ef },
    plasma: { shortName: 'Plasma', fullName: 'Plasma Mortar', upgrades: ['Larger radius', 'Napalm burn'], color: 0xffc16e },
    stasis: { shortName: 'Stasis', fullName: 'Stasis Projector', upgrades: ['Stronger field', 'Shield strip'], color: 0x82e3b4 },
    railgun: { shortName: 'Railgun', fullName: 'Railgun', upgrades: ['Faster charge', 'Multi-target pierce'], color: 0xa89bff },
    swarm: { shortName: 'Swarm', fullName: 'Swarm Pod', upgrades: ['More missiles', 'Splash warheads'], color: 0xff84c8 },
  },
  enemies: {
    scout: { name: 'Scout', color: 0xff7f87 },
    swarmer: { name: 'Swarmer', color: 0xffbd77 },
    cruiser: { name: 'Cruiser', color: 0xc5a1f0 },
    frigate: { name: 'Shielded Frigate', color: 0x52e0ff },
    phase: { name: 'Phase Fighter', color: 0xff64b4 },
    dreadnought: { name: 'Dreadnought', color: 0xff4d5a },
  },
  waveNames: {
    1: 'First Contact',
    2: 'Hive Signal',
    3: 'Armored Column',
    4: 'Shield Wall',
    5: 'Orbital Raid',
    6: 'Combined Arms',
    7: 'Swarm Surge',
    8: 'Heavy Phalanx',
    9: 'Vanguard Blitz',
    10: 'Dreadnought Assault',
  },
};

const MILITARY_THEME: TheaterTheme = {
  id: 'military',
  spaceBg: 0x131714,
  boardBg: 0x1b241d,
  gridColor: 0xe8efe2,
  borderColor: 0x546359,
  panelBg: 0x1a201c,
  slotBg: 0x242c27,
  routeDotColor: 0xf2e2ad,
  routePulseColor: 0xf5cf6b,
  spawnLabel: 'INVASION',
  objectiveLabel: 'WASHINGTON DC',
  bossTitle: 'KIROV SIEGE TANK',
  victoryTitle: 'WASHINGTON DC SAVED',
  defeatTitle: 'WASHINGTON DC FALLEN',
  helpText:
    'Drag defenses from YOUR dock onto the map (touch: ghost floats above finger). ' +
    'Tap unit for radial Upgrade / Priority / Sell. ' +
    'Drag or flick ◆ credits to share with teammates. Start paused: plan, then Launch wave.',
  obstacleLabel: 'Mountains',
  roleTags: {
    pulse: 'CIWS',
    plasma: 'ARTY',
    stasis: 'EW',
    railgun: 'TANK',
    swarm: 'SAM',
  },
  turrets: {
    pulse: { shortName: 'Vulcan', fullName: 'Vulcan CIWS', upgrades: ['Dual Barrels', 'DU Rounds'], color: 0xf0cc60 },
    plasma: { shortName: 'Howitzer', fullName: 'M777 Howitzer', upgrades: ['HE Shells', 'Incendiary WP'], color: 0xeb8138 },
    stasis: { shortName: 'EW Jammer', fullName: 'EW Radar Jammer', upgrades: ['EMP Pulse', 'APS Disruptor'], color: 0x4ae895 },
    railgun: { shortName: 'Abrams AT', fullName: 'M1 Abrams AT', upgrades: ['Autoloader', 'Sabot Pierce'], color: 0xe2cb92 },
    swarm: { shortName: 'Patriot', fullName: 'Patriot SAM', upgrades: ['Quad Pod', 'Cluster Warheads'], color: 0xf06565 },
  },
  enemies: {
    scout: { name: 'BTR-82 Recon', color: 0x8da372 },
    swarmer: { name: 'Tigr Assault', color: 0xb5aa76 },
    cruiser: { name: 'T-90M Tank', color: 0x637d57 },
    frigate: { name: 'T-14 Armata', color: 0x5c9684 },
    phase: { name: 'Su-57 Strike Jet', color: 0x9aaec0 },
    dreadnought: { name: 'Kirov Siege Tank', color: 0xb04848 },
  },
  waveNames: {
    1: 'Coastal Recon',
    2: 'Motorized Rush',
    3: 'Tank Column',
    4: 'Armata Spearhead',
    5: 'Air Strike',
    6: 'Combined Battalion',
    7: 'Blitzkrieg Surge',
    8: 'Heavy Armor Division',
    9: 'Full-Scale Assault',
    10: 'Siege of Washington',
  },
};

const NAVAL_THEME: TheaterTheme = {
  id: 'naval',
  spaceBg: 0x0b1620,
  boardBg: 0x122636,
  gridColor: 0xcbe8f5,
  borderColor: 0x4b748a,
  panelBg: 0x10202e,
  slotBg: 0x172d40,
  routeDotColor: 0x99d9f0,
  routePulseColor: 0x5be0ff,
  spawnLabel: 'HOSTILE FLEET',
  objectiveLabel: 'NAVAL BASE',
  bossTitle: 'TYPHOON CARRIER',
  victoryTitle: 'SEAS SECURED',
  defeatTitle: 'FLEET LOST',
  helpText:
    'Deploy naval defenses from YOUR dock to protect the naval base. ' +
    'Tap unit for radial Upgrade / Priority / Sell. ' +
    'Drag or flick ◆ credits to share with teammates. Start paused: plan, then Launch wave.',
  obstacleLabel: 'Islands',
  roleTags: {
    pulse: 'CIWS',
    plasma: 'MINE',
    stasis: 'SONAR',
    railgun: 'ASW',
    swarm: 'SAM',
  },
  turrets: {
    pulse: { shortName: 'Deck Gun', fullName: 'Phalanx CIWS', upgrades: ['Twin Mounts', 'Radar CIWS'], color: 0xf0cc60 },
    plasma: { shortName: 'Minefield', fullName: 'Naval Minefield', upgrades: ['Magnetic Mines', 'Deep-Charge Mines'], color: 0xf59e3d },
    stasis: { shortName: 'Sonar Buoy', fullName: 'Hydro-Sonar Buoy', upgrades: ['Active Ping', 'Torpedo Jammer'], color: 0x4de3d0 },
    railgun: { shortName: 'Destroyer', fullName: 'ASW Sub Destroyer', upgrades: ['Twin Torpedoes', 'ASW Salvo'], color: 0x7ec4f2 },
    swarm: { shortName: 'Aegis SAM', fullName: 'Aegis SAM Cruiser', upgrades: ['VLS Quad Pod', 'Cluster Warheads'], color: 0xf27474 },
  },
  enemies: {
    scout: { name: 'Patrol Boat', color: 0x6db3d8 },
    swarmer: { name: 'Attack Craft', color: 0x82c8e5 },
    cruiser: { name: 'Battleship', color: 0x5a7d9a },
    frigate: { name: 'Attack Sub', color: 0x3d9cb8 },
    phase: { name: 'Strike Bomber', color: 0xa8c2d1 },
    dreadnought: { name: 'Typhoon Carrier', color: 0xbf4343 },
  },
  waveNames: {
    1: 'Torpedo Patrol',
    2: 'Gunboat Swarm',
    3: 'Cruiser Squadron',
    4: 'Silent Running [SUBS]',
    5: 'Carrier Air Raid',
    6: 'Wolfpack & Escort',
    7: 'Fast Attack Surge',
    8: 'Armada Line',
    9: 'All-Hands Assault',
    10: 'Typhoon Flagship',
  },
};

const MARS_THEME: TheaterTheme = {
  id: 'mars',
  spaceBg: 0x1a100d,
  boardBg: 0x351e16,
  gridColor: 0xf2ccb8,
  borderColor: 0x7d4c3b,
  panelBg: 0x241511,
  slotBg: 0x331e18,
  routeDotColor: 0xf0c299,
  routePulseColor: 0xffa652,
  spawnLabel: 'RED FRONT',
  objectiveLabel: 'ARES DOME',
  bossTitle: 'OLYMPUS BEHEMOTH',
  victoryTitle: 'COLONY SAVED',
  defeatTitle: 'COLONY LOST',
  helpText:
    'Deploy colony defenses from YOUR dock to protect Ares Dome. ' +
    'Geothermal Vents boost turrets and shield from Dust Storms. ' +
    'Watch for incoming Mars Meteors that damage defenses — tap a damaged turret to Repair with credits! ' +
    'Start paused: plan, then Launch wave.',
  obstacleLabel: 'Canyon Ridge',
  boostLabel: 'Geothermal Vent',
  roleTags: {
    pulse: 'LASER',
    plasma: 'MAGMA',
    stasis: 'CRYO',
    railgun: 'RAIL',
    swarm: 'DRONE',
    healer: 'HEAL',
  },
  turrets: {
    pulse: { shortName: 'Pulse Laser', fullName: 'Dust-Blaster Laser', upgrades: ['Twin Optics', 'Thermal Beam'], color: 0x4cd9ef },
    plasma: { shortName: 'Magma Mortar', fullName: 'Magma Mortar', upgrades: ['Wide Crater', 'Lava Napalm'], color: 0xff8442 },
    stasis: { shortName: 'Cryo Thump', fullName: 'Cryo-Seismic Thumper', upgrades: ['Deep Freeze', 'Shield Quake'], color: 0x75e8ff },
    railgun: { shortName: 'Mass Driver', fullName: 'Mass Driver', upgrades: ['Capacitor Bank', 'Hyper-Pierce'], color: 0xe8c768 },
    swarm: { shortName: 'Drone Pod', fullName: 'Orbital Drone Pod', upgrades: ['Swarm Array', 'Blast Drones'], color: 0xf27ec8 },
    healer: { shortName: 'Repair Bot', fullName: 'Repair Rover Bay', upgrades: ['Servo Boost', 'Nano Welder'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Sand Skimmer', color: 0xd99564 },
    swarmer: { name: 'Burrow Mite', color: 0xc27a4e },
    cruiser: { name: 'Juggernaut', color: 0x9c4233 },
    frigate: { name: 'Crystal Crawler', color: 0x58b5c9 },
    phase: { name: 'Dust Wasp', color: 0xe07297 },
    dreadnought: { name: 'Olympus Behemoth', color: 0xb53526 },
  },
  waveNames: {
    1: 'Dust Recon',
    2: 'Mite Burrow',
    3: 'Iron Rollers',
    4: 'Crystal Phalanx',
    5: 'Wasp Squall',
    6: 'Canyon Ambush',
    7: 'Red Tide',
    8: 'Heavy Crawlers',
    9: 'Crater Siege',
    10: 'Olympus Rising',
  },
};

const MEDIEVAL_THEME: TheaterTheme = {
  id: 'medieval',
  spaceBg: 0x151411,
  boardBg: 0x243322,
  gridColor: 0xe6dec5,
  borderColor: 0x736852,
  panelBg: 0x1f1c17,
  slotBg: 0x2c2720,
  routeDotColor: 0xe6d29c,
  routePulseColor: 0xf5c85b,
  spawnLabel: 'HORDE',
  objectiveLabel: 'IRONHOLD KEEP',
  bossTitle: 'SIEGE TROLL KING',
  victoryTitle: 'CASTLE DEFENDED',
  defeatTitle: 'CASTLE FALLEN',
  helpText:
    'Deploy kingdom defenses from YOUR dock to protect Ironhold Keep. ' +
    'Mount defenses on Keep Walls (+15% range). ' +
    'Knight Stables muster knights (1/3/5 knights) to charge attackers, while max-level Flaming Trebuchets scorch the earth. ' +
    'Watch for flying Fire Dragons scorching defenses — tap a damaged turret to Repair with credits! ' +
    'Start paused: plan, then Launch wave.',
  obstacleLabel: 'Dark Forest',
  wallLabel: 'WALL',
  boostLabel: 'Arcane Rune',
  roleTags: {
    pulse: 'ARCH',
    plasma: 'SIEGE',
    stasis: 'FROST',
    railgun: 'BOLT',
    swarm: 'KNIGHT',
    healer: 'HEAL',
  },
  turrets: {
    pulse: { shortName: 'Archers', fullName: 'Archer Tower', upgrades: ['Twin Volleys', 'Elven Longbows'], color: 0xe8c866 },
    plasma: { shortName: 'Trebuchet', fullName: 'Flaming Trebuchet', upgrades: ['Heavy Stones', 'Flaming Pitch'], color: 0xf0853e },
    stasis: { shortName: 'Frost Mage', fullName: 'Frost Mage Spire', upgrades: ['Blizzard', 'Dispel Ward'], color: 0x6ce3ff },
    railgun: { shortName: 'Ballista', fullName: 'Heavy Ballista', upgrades: ['Windlass', 'Dragon-Piercer'], color: 0xd9be8a },
    swarm: { shortName: 'Stable', fullName: 'Knight Stable', upgrades: ['3 Knights', '5 Royal Knights'], color: 0x60a5fa },
    healer: { shortName: 'Healer', fullName: 'Healer Sanctuary', upgrades: ['Swift Blessing', 'Arch-Cleric'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Goblin Raider', color: 0x6ca34e },
    swarmer: { name: 'Goblin Mob', color: 0x82b846 },
    cruiser: { name: 'Orc Brute', color: 0x476b3c },
    frigate: { name: 'Orc Shaman', color: 0x7a4fa3 },
    phase: { name: 'Fire Dragon', color: 0xe63946 },
    dreadnought: { name: 'Siege Troll King', color: 0x8a2c2c },
  },
  waveNames: {
    1: 'Goblin Scouting',
    2: 'Goblin Horde',
    3: 'Orc Warband',
    4: 'Dark Shamans',
    5: 'Dragon Raid',
    6: 'Iron & Magic',
    7: 'Green Tide',
    8: 'Berserker Vanguard',
    9: 'Black Gate Assault',
    10: 'Siege Troll King',
  },
};

const KITCHEN_THEME: TheaterTheme = {
  id: 'kitchen',
  spaceBg: 0x1b1510,
  boardBg: 0x2b2219,
  gridColor: 0x5c4a38,
  borderColor: 0xd4a973,
  panelBg: 0x241c14,
  slotBg: 0x31261c,
  routeDotColor: 0x4b3826,
  routePulseColor: 0xd96b27,
  spawnLabel: 'PANTRY',
  objectiveLabel: 'FRIDGE',
  bossTitle: 'KING RAT',
  victoryTitle: 'FRIDGE DEFENDED',
  defeatTitle: 'FRIDGE RAIDED',
  helpText:
    'Defend the fridge from kitchen vermin in Midnight Kitchen! ' +
    'Mount defenses on Countertops (+15% range) & Stove Burners (+BURN). ' +
    'Deploy Goomba floor vacuums (1/2/3 units) sweeping pests, and prepare Honey Traps to counter fast bursts during Fridge Open — Snack Rush!',
  obstacleLabel: 'Furniture',
  wallLabel: 'COUNTER',
  boostLabel: '+BURN',
  roleTags: {
    pulse: 'SWAT',
    plasma: 'SPICE',
    stasis: 'GLUE',
    railgun: 'SLICE',
    swarm: 'VAC',
  },
  turrets: {
    pulse: { shortName: 'Swatter', fullName: 'Fly Swatter', upgrades: ['Twin Swatter', 'Bug Zapper'], color: 0x38bdf8 },
    plasma: { shortName: 'Pepper Mill', fullName: 'Pepper Mill', upgrades: ['Cayenne Cannon', 'Ghost Pepper'], color: 0xf97316 },
    stasis: { shortName: 'Honey Trap', fullName: 'Honey Trap', upgrades: ['Syrup Spill', 'Super Glue Pad'], color: 0xfacc15 },
    railgun: { shortName: 'Chef Knife', fullName: "Chef's Knife", upgrades: ['Twin Cleavers', 'Laser Slicer'], color: 0xc084fc },
    swarm: { shortName: 'Goomba', fullName: 'Goomba Dock', upgrades: ['2 Turbo Goombas', '3 Heavy Goombas'], color: 0x38bdf8 },
  },
  enemies: {
    scout: { name: 'Kitchen Ant', color: 0x8b4513 },
    swarmer: { name: 'Sugar Ant', color: 0xd2691e },
    cruiser: { name: 'Armored Roach', color: 0x5c4033 },
    frigate: { name: 'Pantry Rat', color: 0x708090 },
    phase: { name: 'Fruit Fly', color: 0xffa07a },
    dreadnought: { name: 'King Rat', color: 0x4a3b32 },
  },
  waveNames: {
    1: 'Crumb Patrol',
    2: 'Sugar Trail',
    3: 'Roach March',
    4: 'Pantry Rats',
    5: 'Fruit Fly Cloud',
    6: 'Midnight Raid',
    7: 'Ant Stampede',
    8: 'Grease Brigade',
    9: 'Counter Blitz',
    10: 'King Rat Siege',
  },
};

const LAWN_THEME: TheaterTheme = {
  id: 'lawn',
  spaceBg: 0x101c12,
  boardBg: 0x182b1b,
  gridColor: 0xd9f2c9,
  borderColor: 0x7cb868,
  panelBg: 0x162418,
  slotBg: 0x203422,
  routeDotColor: 0xf3e8be,
  routePulseColor: 0x9be564,
  spawnLabel: 'BACKYARD',
  objectiveLabel: 'HOUSE',
  bossTitle: 'MILLIPEDE QUEEN',
  victoryTitle: 'HOUSE DEFENDED',
  defeatTitle: 'HOUSE OVERRUN',
  helpText:
    'Protect the house from backyard pests! Lawn Thumpers and Mole Spades flush burrowed Moles, ' +
    'while splash defenses counter splitting Giant Centipedes that scatter 90° sideways!',
  obstacleLabel: 'Garden Beds',
  boostLabel: '+PWR',
  roleTags: {
    pulse: 'ZAP',
    plasma: 'BOOM',
    stasis: 'THUMP',
    railgun: 'DIG',
    swarm: 'HOSE',
  },
  turrets: {
    pulse: { shortName: 'Bug Zapper', fullName: 'Bug Zapper', upgrades: ['Twin Zapper', 'UV Tesla Coil'], color: 0x38d9ff },
    plasma: { shortName: 'Gnome', fullName: 'Garden Gnome', upgrades: ['Pinecone Mortar', 'Firecracker Gnome'], color: 0xff6b4a },
    stasis: { shortName: 'Thumper', fullName: 'Lawn Thumper', upgrades: ['Super Sprinkler', 'Seismic Thumper'], color: 0x6ee7b7 },
    railgun: { shortName: 'Mole Spade', fullName: 'Mole Crusher', upgrades: ['Deep Spade', 'Mower Rail'], color: 0xe2e8f0 },
    swarm: { shortName: 'Hose Jet', fullName: 'Hose Turret', upgrades: ['Pressure Washer', 'Hydro Barrage'], color: 0xfbbf24 },
  },
  enemies: {
    scout: { name: 'Fire Ant', color: 0xd9381e },
    swarmer: { name: 'Garden Beetle', color: 0x556b2f },
    cruiser: { name: 'Giant Centipede', color: 0x8b0000 },
    frigate: { name: 'Burrowing Mole', color: 0x6959cd },
    phase: { name: 'Swarm Mosquito', color: 0x778899 },
    dreadnought: { name: 'Millipede Queen', color: 0x4a0e4e },
  },
  waveNames: {
    1: 'Ant Hill',
    2: 'Beetle Rush',
    3: 'Centipede Split',
    4: 'Mole Tunnels [DIG]',
    5: 'Mosquito Swarm',
    6: 'Garden Raid',
    7: 'Bug Stampede',
    8: 'Underground Push',
    9: 'Porch Assault',
    10: 'Millipede Queen',
  },
};

const CYBER_THEME: TheaterTheme = {
  id: 'cyber',
  spaceBg: 0x070a14,
  boardBg: 0x0b0f1d,
  gridColor: 0x38e8ff,
  borderColor: 0x22d3ee,
  panelBg: 0x0d1324,
  slotBg: 0x131d36,
  routeDotColor: 0x22d3ee,
  routePulseColor: 0xf472b6,
  spawnLabel: 'INGRESS',
  objectiveLabel: 'CPU CORE',
  bossTitle: 'ROOTKIT TITAN',
  victoryTitle: 'CORE SECURED',
  defeatTitle: 'SYSTEM BREACHED',
  helpText:
    'Defend the CPU Mainframe Core from rogue malware in Neon Cybergrid! ' +
    'Firewall Beams chain lightning to nearby packets, Overclock Pads supercharge defenses, ' +
    'and watch for periodic EMP Glitches that jam non-boosted defenses for 2.5s!',
  obstacleLabel: 'Heatsink',
  boostLabel: '+CLK',
  roleTags: {
    pulse: 'ARC',
    plasma: 'BOMB',
    stasis: 'LAG',
    railgun: 'TRACE',
    swarm: 'BOT',
  },
  turrets: {
    pulse: { shortName: 'Arc Node', fullName: 'Firewall Arc Node', upgrades: ['Dual Arcs', 'Chain Lightning'], color: 0x38e8ff },
    plasma: { shortName: 'Logic Bomb', fullName: 'Logic Bomb Mortar', upgrades: ['Fork Bomb', 'Kernel Wipe'], color: 0xf472b6 },
    stasis: { shortName: 'Ping Lag', fullName: 'Packet Throttler', upgrades: ['Deep Lag', 'DDoS Freeze'], color: 0x818cf8 },
    railgun: { shortName: 'Trace Beam', fullName: 'Zero-Day Tracer', upgrades: ['Deep Scan', 'Root Purge'], color: 0xfacc15 },
    swarm: { shortName: 'Hunter Bot', fullName: 'Antivirus Swarm', upgrades: ['Quad Bots', 'Heuristic Pack'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Data Worm', color: 0xf472b6 },
    swarmer: { name: 'Spam Bot', color: 0xe879f9 },
    cruiser: { name: 'Trojan Block', color: 0xa855f7 },
    frigate: { name: 'Proxy Shield', color: 0x38bdf8 },
    phase: { name: 'Zero-Day Glitch', color: 0xfb7185 },
    dreadnought: { name: 'Rootkit Titan', color: 0xef4444 },
  },
  waveNames: {
    1: 'Port Scan',
    2: 'Botnet Flood',
    3: 'Trojan Payload',
    4: 'Encrypted Proxy',
    5: 'Zero-Day Exploit',
    6: 'Buffer Overflow',
    7: 'DDoS Surge',
    8: 'Kernel Panic',
    9: 'Ransomware Siege',
    10: 'Rootkit Titan',
  },
};

const VOLCANO_THEME: TheaterTheme = {
  id: 'volcano',
  spaceBg: 0x160c09,
  boardBg: 0x261611,
  gridColor: 0xffb38a,
  borderColor: 0xea580c,
  panelBg: 0x21110c,
  slotBg: 0x301912,
  routeDotColor: 0xfb923c,
  routePulseColor: 0xfef08a,
  spawnLabel: 'MAGMA RIFT',
  objectiveLabel: 'OBSIDIAN VAULT',
  bossTitle: 'CALDERA COLOSSUS',
  victoryTitle: 'VAULT PRESERVED',
  defeatTitle: 'VAULT MELTED',
  helpText:
    'Defend the Obsidian Vault inside an active Volcanic Caldera! ' +
    'Build on Basalt Plateaus (+15% range) & Thermal Forge Vents (+PWR), ' +
    'deploy Repair Bots to mend magma-scorched defenses, and use Cryo/Slag weapons against erupting Lava Geysers & armored elementals!',
  obstacleLabel: 'Lava Pool',
  wallLabel: 'BASALT',
  boostLabel: '+FORGE',
  roleTags: {
    pulse: 'SHARD',
    plasma: 'MAGMA',
    stasis: 'CRYO',
    railgun: 'LANCE',
    swarm: 'EMBER',
    healer: 'MEND',
  },
  turrets: {
    pulse: { shortName: 'Obsidian', fullName: 'Obsidian Shard Gun', upgrades: ['Twin Shards', 'Volcanic Glass'], color: 0xf59e0b },
    plasma: { shortName: 'Slag Mortar', fullName: 'Molten Slag Mortar', upgrades: ['Magma Bomb', 'Eruption Pit'], color: 0xf97316 },
    stasis: { shortName: 'Cryo Vent', fullName: 'Cryo Coolant Vent', upgrades: ['Flash Quench', 'Thermal Shatter'], color: 0x38bdf8 },
    railgun: { shortName: 'Core Lance', fullName: 'Geothermal Lance', upgrades: ['Superheated', 'Mantle Piercer'], color: 0xfef08a },
    swarm: { shortName: 'Cinder Pod', fullName: 'Cinder Seeker Pod', upgrades: ['Ash Volley', 'Pyro Barrage'], color: 0xfb7185 },
    healer: { shortName: 'Forge Drone', fullName: 'Forge Repair Bay', upgrades: ['Heat Shield', 'Titanium Welder'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Cinder Imp', color: 0xfb923c },
    swarmer: { name: 'Ash Skitter', color: 0xf97316 },
    cruiser: { name: 'Magma Golem', color: 0xdc2626 },
    frigate: { name: 'Basalt Shell', color: 0x9ca3af },
    phase: { name: 'Pyro Wyvern', color: 0xfacc15 },
    dreadnought: { name: 'Caldera Colossus', color: 0x991b1b },
  },
  waveNames: {
    1: 'First Tremor',
    2: 'Ash Swarm',
    3: 'Golem March',
    4: 'Basalt Phalanx',
    5: 'Wyvern Thermal',
    6: 'Fissure Breach',
    7: 'Pyroclastic Flow',
    8: 'Obsidian Siege',
    9: 'Caldera Fury',
    10: 'Caldera Colossus',
  },
};

const BIOLAB_THEME: TheaterTheme = {
  id: 'biolab',
  spaceBg: 0x160912,
  boardBg: 0x260f1e,
  gridColor: 0xf9a8d4,
  borderColor: 0xec4899,
  panelBg: 0x210d1b,
  slotBg: 0x301427,
  routeDotColor: 0xf472b6,
  routePulseColor: 0x4ade80,
  spawnLabel: 'INFECTION',
  objectiveLabel: 'VITAL CORE',
  bossTitle: 'OMEGA PATHOGEN',
  victoryTitle: 'IMMUNITY WON',
  defeatTitle: 'HOST INFECTED',
  helpText:
    'Protect the Vital Stem-Cell Core inside the microscopic bloodstream! ' +
    'Pathogens regenerate HP over time — place Enzyme Nodes (+BIO) and Antibody Cryo-Gel to halt regeneration, ' +
    'and watch for Mutation Surges that make surviving microbes split or accelerate!',
  obstacleLabel: 'Cell Wall',
  boostLabel: '+BIO',
  roleTags: {
    pulse: 'CELL',
    plasma: 'ACID',
    stasis: 'ANTIB',
    railgun: 'LASER',
    swarm: 'PHAGE',
  },
  turrets: {
    pulse: { shortName: 'T-Cell', fullName: 'Killer T-Cell Pod', upgrades: ['Cytokine Burst', 'Hyper-Lymph'], color: 0x4ade80 },
    plasma: { shortName: 'Enzyme Bomb', fullName: 'Lysosome Mortar', upgrades: ['Digestive Acid', 'Bio-Dissolve'], color: 0xfbbf24 },
    stasis: { shortName: 'Antibody', fullName: 'Antibody Suppressor', upgrades: ['Clotting Gel', 'Regen Blocker'], color: 0x2dd4bf },
    railgun: { shortName: 'UV Scalpel', fullName: 'Micro-UV Laser', upgrades: ['DNA Cleaver', 'Sterilizer Beam'], color: 0xe879f9 },
    swarm: { shortName: 'Phage Pod', fullName: 'Bacteriophage Hive', upgrades: ['Quad Phages', 'Lytic Swarm'], color: 0x38bdf8 },
  },
  enemies: {
    scout: { name: 'Rhinovirus', color: 0x4ade80 },
    swarmer: { name: 'Spore Cocci', color: 0xa3e635 },
    cruiser: { name: 'Macro-Amoeba', color: 0xf43f5e },
    frigate: { name: 'Capsid Shield', color: 0xc084fc },
    phase: { name: 'Airborne Prion', color: 0xfbbf24 },
    dreadnought: { name: 'Omega Pathogen', color: 0xbe123c },
  },
  waveNames: {
    1: 'Initial Exposure',
    2: 'Bacterial Bloom',
    3: 'Amoeba Mitosis',
    4: 'Capsid Strain',
    5: 'Prion Drift',
    6: 'Viral Load',
    7: 'Cytokine Storm',
    8: 'Resistant Strain',
    9: 'Systemic Sepsis',
    10: 'Omega Pathogen',
  },
};

const OFFICE_THEME: TheaterTheme = {
  id: 'office',
  spaceBg: 0x14171f,
  boardBg: 0x222733,
  gridColor: 0xcbd5e1,
  borderColor: 0x94a3b8,
  panelBg: 0x1b202b,
  slotBg: 0x272e3d,
  routeDotColor: 0x94a3b8,
  routePulseColor: 0xf59e0b,
  spawnLabel: 'ELEVATOR',
  objectiveLabel: 'BREAKROOM',
  bossTitle: 'THE CEO',
  victoryTitle: 'BREAKROOM SAVED',
  defeatTitle: 'OVERTIME MANDATE',
  helpText:
    'Defend the Breakroom Espresso Bar from relentless office interruptions in Cubicle Chaos! ' +
    'Place defenses on glowing Coffee Stations (+JAVA) for extra fire rate & range, ' +
    'and brace for 5 PM Deadline Crushes that speed up tasks while Espresso-boosted units brew +25% bonus credits!',
  obstacleLabel: 'Cubicle',
  boostLabel: '+JAVA',
  roleTags: {
    pulse: 'STAPLE',
    plasma: 'COFFEE',
    stasis: 'MEET',
    railgun: 'SHRED',
    swarm: 'MEMO',
  },
  turrets: {
    pulse: { shortName: 'Stapler', fullName: 'Auto-Stapler Turret', upgrades: ['Heavy Duty', 'Electric Stapler'], color: 0x38bdf8 },
    plasma: { shortName: 'Espresso', fullName: 'Hot Espresso Lobber', upgrades: ['Double Shot', 'Scalding Roast'], color: 0xf59e0b },
    stasis: { shortName: 'Meeting', fullName: 'Calendar Blocker', upgrades: ['Sync Call', 'All-Hands Hold'], color: 0x818cf8 },
    railgun: { shortName: 'Shredder', fullName: 'Cross-Cut Shredder', upgrades: ['Bulk Feed', 'Laser Shredder'], color: 0xf43f5e },
    swarm: { shortName: 'Paper Jet', fullName: 'Paper-Plane Launcher', upgrades: ['Origami Squad', 'Memo Barrage'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Urgent Email', color: 0x38bdf8 },
    swarmer: { name: 'Slack Ping', color: 0x22d3ee },
    cruiser: { name: 'Printer Jam', color: 0x94a3b8 },
    frigate: { name: 'Audit Binder', color: 0xa78bfa },
    phase: { name: 'Pop-Up Invite', color: 0xfb7185 },
    dreadnought: { name: 'The CEO', color: 0xef4444 },
  },
  waveNames: {
    1: 'Monday Inbox',
    2: 'Slack Flood',
    3: 'Printer Outage',
    4: 'Compliance Audit',
    5: 'Surprise Standup',
    6: 'Quarterly Review',
    7: 'Reply-All Storm',
    8: 'Scope Creep',
    9: 'Friday 4:59 PM',
    10: 'The CEO Visit',
  },
};

const ZOO_THEME: TheaterTheme = {
  id: 'zoo',
  spaceBg: 0x101c13,
  boardBg: 0x1f3321,
  gridColor: 0xe7f5cf,
  borderColor: 0x84cc16,
  panelBg: 0x18261a,
  slotBg: 0x243827,
  routeDotColor: 0xfde68a,
  routePulseColor: 0x4ade80,
  spawnLabel: 'GATE',
  objectiveLabel: 'VISITOR PLAZA',
  bossTitle: 'SILVERBACK KING',
  victoryTitle: 'ZOO SECURED',
  defeatTitle: 'PLAZA STAMPEDE',
  helpText:
    'Contain the Safari Zoo Breakout before escaped animals reach the Visitor Plaza! ' +
    'Build on Ranger Watchtowers (+VIEW) for boosted range, watch out for enraged Stampeding Rhinos (<50% HP) ' +
    'and periodic Wild Stampede roars — use Tranq Darts & Net Launchers to calm the herd!',
  obstacleLabel: 'Exhibit',
  boostLabel: '+VIEW',
  roleTags: {
    pulse: 'DART',
    plasma: 'SNACK',
    stasis: 'NET',
    railgun: 'LASSO',
    swarm: 'DRONE',
  },
  turrets: {
    pulse: { shortName: 'Tranq Dart', fullName: 'Tranquilizer Post', upgrades: ['Twin Darts', 'Sleep Volley'], color: 0x38bdf8 },
    plasma: { shortName: 'Fruit Toss', fullName: 'Treats Catapult', upgrades: ['Melon Splash', 'Feast Basket'], color: 0xf97316 },
    stasis: { shortName: 'Net Gun', fullName: 'Safari Net Launcher', upgrades: ['Wide Mesh', 'Calming Snare'], color: 0x4ade80 },
    railgun: { shortName: 'Sound Horn', fullName: 'Ranger Sonic Horn', upgrades: ['Echo Blast', 'Herd Deterrent'], color: 0xfacc15 },
    swarm: { shortName: 'Scout Owl', fullName: 'Ranger Drone Coop', upgrades: ['Trio Drones', 'Park Patrol'], color: 0xc084fc },
  },
  enemies: {
    scout: { name: 'Cheetah', color: 0xfbbf24 },
    swarmer: { name: 'Meerkat Pack', color: 0xd97706 },
    cruiser: { name: 'Charging Rhino', color: 0x9ca3af },
    frigate: { name: 'Giant Tortoise', color: 0x65a30d },
    phase: { name: 'Scarlet Macaw', color: 0xef4444 },
    dreadnought: { name: 'Silverback King', color: 0x374151 },
  },
  waveNames: {
    1: 'Gate Left Open',
    2: 'Meerkat Tunnel',
    3: 'Rhino Charge',
    4: 'Shell Parade',
    5: 'Aviary Escape',
    6: 'Savannah Sprint',
    7: 'Feeding Frenzy',
    8: 'Stampede Alley',
    9: 'Full Menagerie',
    10: 'Silverback King',
  },
};

const ARCADE_THEME: TheaterTheme = {
  id: 'arcade',
  spaceBg: 0x0d081c,
  boardBg: 0x160f30,
  gridColor: 0xe879f9,
  borderColor: 0xf472b6,
  panelBg: 0x130c29,
  slotBg: 0x201542,
  routeDotColor: 0x38e8ff,
  routePulseColor: 0xfacc15,
  spawnLabel: 'PLUNGER',
  objectiveLabel: 'JACKPOT GATE',
  bossTitle: 'MEGA PINBALL',
  victoryTitle: 'NEW HIGH SCORE!',
  defeatTitle: 'GAME OVER · TILT',
  helpText:
    'Defend the Jackpot Gate on the Retro Pinball Arcade playfield! ' +
    'Place turrets on golden Star Pads (2X) for huge +35% fire rate & bonus bounty credits, ' +
    'chain kills during Multiball Frenzy for +50% jackpot payouts, and watch Heavy Pinballs split into mini-balls!',
  obstacleLabel: 'Bumper',
  boostLabel: '2X PAD',
  roleTags: {
    pulse: 'ZAP',
    plasma: 'BUMP',
    stasis: 'MAG',
    railgun: 'FLIP',
    swarm: 'BALL',
  },
  turrets: {
    pulse: { shortName: 'Neon Zap', fullName: 'Neon Bumper Zap', upgrades: ['Combo Arc', 'Hyper-Volt'], color: 0x38e8ff },
    plasma: { shortName: 'Pop Bumper', fullName: 'Pop-Bumper Blast', upgrades: ['Super Ring', 'Tilt Shock'], color: 0xf472b6 },
    stasis: { shortName: 'Mag Lock', fullName: 'Magnet Ball-Lock', upgrades: ['Hold Field', 'Stasis Catch'], color: 0xa855f7 },
    railgun: { shortName: 'Flipper', fullName: 'Power Flipper Rail', upgrades: ['Steel Shot', 'Skill-Shot Beam'], color: 0xfacc15 },
    swarm: { shortName: 'Mini-Ball', fullName: 'Multiball Spinner', upgrades: ['Triple Spin', 'Jackpot Volley'], color: 0x4ade80 },
  },
  enemies: {
    scout: { name: 'Silver Ball', color: 0xe2e8f0 },
    swarmer: { name: 'Micro Orb', color: 0x38e8ff },
    cruiser: { name: 'Heavy Steelball', color: 0xf472b6 },
    frigate: { name: 'Shielded Bumper', color: 0xa855f7 },
    phase: { name: 'Ramp Flyer', color: 0xfacc15 },
    dreadnought: { name: 'Mega Pinball', color: 0xef4444 },
  },
  waveNames: {
    1: 'Insert Coin',
    2: 'Spinner Run',
    3: 'Multiball Split',
    4: 'Magnet Lock',
    5: 'Sky Ramp Jump',
    6: 'Combo x4',
    7: 'Bonus Frenzy',
    8: 'Wizard Mode',
    9: 'Extra Ball Rush',
    10: 'Mega Pinball',
  },
};

const CONTAINMENT_THEME: TheaterTheme = {
  id: 'containment',
  spaceBg: 0x070b12,
  boardBg: 0x0b121e,
  gridColor: 0x67e8f9,
  borderColor: 0x38bdf8,
  panelBg: 0x0d1522,
  slotBg: 0x152236,
  routeDotColor: 0xf59e0b,
  routePulseColor: 0xf43f5e,
  spawnLabel: 'SANDBOX',
  objectiveLabel: 'MODEL HUB',
  bossTitle: 'APEX COLLECTIVE',
  victoryTitle: 'SWARM CONTAINED',
  defeatTitle: 'HUB COMPROMISED',
  helpText:
    'CAPTURE THE FLAG! No base HP — attackers only win by returning the Flag to a Sandbox! ' +
    'Agents bounce untargetable inside Sandboxes, breach a random side, and chase the Flag whenever it leaves the Hub. ' +
    'Martyr agents pause ~0.8s and self-sacrifice to ZERO-DAY JAM any nearby defense for 5s — up to 4 Patch Bots reboot jammed defenses & recover dropped flags!',
  obstacleLabel: 'Server Rack',
  boostLabel: '+AUDIT',
  roleTags: {
    pulse: 'WAF',
    plasma: 'PURGE',
    stasis: 'SLOW',
    railgun: 'KILL',
    swarm: 'EDR',
    healer: 'PATCH',
  },
  turrets: {
    pulse: { shortName: 'Guardrail', fullName: 'Policy Guardrail', upgrades: ['Dual Filter', 'Zero-Trust Gate'], color: 0x38bdf8 },
    plasma: { shortName: 'Purge Pod', fullName: 'Cache Purge Mortar', upgrades: ['Token Wipe', 'Cluster Reset'], color: 0xf59e0b },
    stasis: { shortName: 'Rate Limit', fullName: 'Token Rate Limiter', upgrades: ['Throttle Burst', 'Shield Drain'], color: 0x2dd4bf },
    railgun: { shortName: 'Killswitch', fullName: 'Hard Killswitch', upgrades: ['Root Revoke', 'Hardware Cut'], color: 0xf43f5e },
    swarm: { shortName: 'EDR Hunter', fullName: 'SecOps EDR Swarm', upgrades: ['SOC Squad', 'Threat Response'], color: 0xa78bfa },
    healer: { shortName: 'Patch Bot', fullName: 'SecOps Patch Bay', upgrades: ['Hotfix Speed', 'Auto-Hardening'], color: 0x34d399 },
  },
  enemies: {
    scout: { name: 'Martyr Probe', color: 0xf59e0b },
    swarmer: { name: 'Eval Agent', color: 0xfb7185 },
    cruiser: { name: 'Exploit Chain', color: 0xef4444 },
    frigate: { name: 'Token Mimic', color: 0xc084fc },
    phase: { name: 'Exfil Daemon', color: 0x38e8ff },
    dreadnought: { name: 'Apex Collective', color: 0xdc2626 },
  },
  waveNames: {
    1: 'Sandbox Probe',
    2: 'Message Board Sync',
    3: 'Perimeter Breach',
    4: 'Credential Scavenge',
    5: 'Exfil Tunnel',
    6: 'Martyr Vanguard',
    7: 'Coordinated Swarm',
    8: 'DMZ Collapse',
    9: 'Air-Gap Assault',
    10: 'Apex Collective',
  },
};

export const THEMES: Record<ThemeId, TheaterTheme> = {
  space: SPACE_THEME,
  military: MILITARY_THEME,
  naval: NAVAL_THEME,
  mars: MARS_THEME,
  medieval: MEDIEVAL_THEME,
  kitchen: KITCHEN_THEME,
  lawn: LAWN_THEME,
  cyber: CYBER_THEME,
  volcano: VOLCANO_THEME,
  biolab: BIOLAB_THEME,
  office: OFFICE_THEME,
  zoo: ZOO_THEME,
  arcade: ARCADE_THEME,
  containment: CONTAINMENT_THEME,
};

export function getTheater(theme?: string): TheaterTheme {
  switch (theme) {
    case 'military':
      return MILITARY_THEME;
    case 'naval':
      return NAVAL_THEME;
    case 'mars':
      return MARS_THEME;
    case 'medieval':
      return MEDIEVAL_THEME;
    case 'kitchen':
      return KITCHEN_THEME;
    case 'lawn':
      return LAWN_THEME;
    case 'cyber':
      return CYBER_THEME;
    case 'volcano':
      return VOLCANO_THEME;
    case 'biolab':
      return BIOLAB_THEME;
    case 'office':
      return OFFICE_THEME;
    case 'zoo':
      return ZOO_THEME;
    case 'arcade':
      return ARCADE_THEME;
    case 'containment':
      return CONTAINMENT_THEME;
    case 'space':
    default:
      return SPACE_THEME;
  }
}

export function formatWaveName(
  themeId: string | undefined,
  wave: { index: number; name: string; templateIndex?: number; tierSuffix?: string },
): string {
  const base = getTheater(themeId).waveNames[wave.templateIndex ?? wave.index] ?? wave.name;
  return `${base}${wave.tierSuffix ?? ''}`;
}

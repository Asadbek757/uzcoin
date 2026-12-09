const express = require("express");
const path = require("path");
const crypto = require("crypto");
const { Telegraf, Markup } = require("telegraf");
const { Pool } = require("pg");

const app = express();

const BOT_TOKEN = process.env.BOT_TOKEN;
const DATABASE_URL = process.env.DATABASE_URL;

const PUBLIC_URL =
  process.env.PUBLIC_URL ||
  "https://uzcoin.onrender.com";

const REQUIRED_CHANNEL = "@uzcoin_officiall";
const CHANNEL_URL = "https://t.me/uzcoin_officiall";
const BOT_USERNAME = "UZCoinTapBot";

// Adsgram rewarded Turbo configuration
const ADSGRAM_REWARD_SECRET = process.env.ADSGRAM_REWARD_SECRET || "";
const TURBO_ADS_PER_DAY = 5;
const TURBO_DURATION_SECONDS = 30;
const TURBO_TAP_REWARD = 100;

// =========================
// ADMIN CONFIG
// =========================

const ADMIN_ID = String(process.env.ADMIN_ID || "");

function isAdmin(telegramId) {
  if (!ADMIN_ID) return false;
  return String(telegramId) === ADMIN_ID;
}

async function getAdminFromInitData(initData) {
  try {
    const telegramUser = validateInitData(initData);

    if (!telegramUser) {
      return null;
    }

    if (!isAdmin(telegramUser.id)) {
      return null;
    }

    return telegramUser;

  } catch (error) {
    console.error("Admin auth error:", error);
    return null;
  }
}

if (!BOT_TOKEN) {
  console.error("BOT_TOKEN is missing");
}

if (!DATABASE_URL) {
  console.error("DATABASE_URL is missing");
}

const bot = new Telegraf(BOT_TOKEN);

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  },
  // Uzoq bo'sh turgan ulanishlarni o'zimiz yopamiz (hosting/DB ularni jimgina uzib qo'yadi)
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
  max: 10
});

// Bo'sh ulanish DB tomonidan uzilsa, server qulab tushmasin.
pool.on("error", (error) => {
  console.error("PG pool idle client error:", error.message);
});

process.on("unhandledRejection", (reason) => {
  console.error("unhandledRejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("uncaughtException:", error);
});

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));


/* =====================================================
   LEAGUES
===================================================== */

const LEAGUES = [
  {
    level: 1,
    name: "BRONZE",
    icon: "🥉",
    min: 0
  },
  {
    level: 2,
    name: "SILVER",
    icon: "🥈",
    min: 5000
  },
  {
    level: 3,
    name: "GOLD",
    icon: "🥇",
    min: 50000
  },
  {
    level: 4,
    name: "PLATINUM",
    icon: "💎",
    min: 500000
  },
  {
    level: 5,
    name: "DIAMOND",
    icon: "💠",
    min: 10000000
  },
  {
    level: 6,
    name: "MASTER",
    icon: "👑",
    min: 100000000
  },
  {
    level: 7,
    name: "LEGEND",
    icon: "🌟",
    min: 1000000000
  }
];

function getLeagueByLevel(level) {
  let result = LEAGUES[0];

  for (const league of LEAGUES) {
    if (league.level <= Number(level || 1)) {
      result = league;
    }
  }

  return result;
}

/* =====================================================
   CLAN LEAGUES  (faqat min sonlarini o'zgartiring)
===================================================== */

const CLAN_LEAGUES = [
  { level: 1, name: "BRONZE",   icon: "🥉", min: 0 },
  { level: 2, name: "SILVER",   icon: "🥈", min: 50000000 },
  { level: 3, name: "GOLD",     icon: "🥇", min: 500000000 },
  { level: 4, name: "PLATINUM", icon: "💎", min: 5000000000 },
  { level: 5, name: "DIAMOND",  icon: "💠", min: 100000000000 },
  { level: 6, name: "MASTER",   icon: "👑", min: 1000000000000 },
  { level: 7, name: "LEGEND",   icon: "🌟", min: 10000000000000 }
];

function getClanLeague(totalCoins) {
  let result = CLAN_LEAGUES[0];
  const total = Number(totalCoins || 0);

  for (const item of CLAN_LEAGUES) {
    if (total >= item.min) {
      result = item;
    }
  }

  return result;
}

function getLeagueFromBalance(balance) {
  const amount = Number(balance || 0);

  let result = LEAGUES[0];

  for (const league of LEAGUES) {
    if (amount >= league.min) {
      result = league;
    }
  }

  return result;
}

async function updatePermanentLeague(
  client,
  telegramId,
  balance,
  currentLeagueLevel
) {
  const current = Number(currentLeagueLevel || 1);

  const earnedLeague =
    getLeagueFromBalance(balance);

  const newLevel = Math.max(
    current,
    earnedLeague.level
  );

  if (newLevel !== current) {
    await client.query(
      `
      UPDATE users
      SET
        league_level = $2,
        updated_at = CURRENT_TIMESTAMP
      WHERE telegram_id = $1
      `,
      [telegramId, newLevel]
    );
  }

  return newLevel;
}


/* =====================================================
   COSTS / LEVELS
===================================================== */

const MAX_TAP_LEVEL = 10;
const MAX_ENERGY_LEVEL = 10;

function getTapUpgradeCost(level) {

  const currentLevel =
    Number(level) || 1;

  const costs = [
    1500,     // 1 -> 2
    3500,     // 2 -> 3
    7000,     // 3 -> 4
    15000,    // 4 -> 5
    30000,    // 5 -> 6
    55000,    // 6 -> 7
    85000,    // 7 -> 8
    115000,   // 8 -> 9
    150000    // 9 -> 10
  ];

  if (currentLevel >= MAX_TAP_LEVEL) {
    return 0;
  }

  const index =
    Math.min(
      Math.max(currentLevel - 1, 0),
      costs.length - 1
    );

  return costs[index];
}


function getMaxEnergy(level) {

  const currentLevel =
    Number(level) || 1;

  const limits = [
    500,      // Level 1
    1000,     // Level 2
    1500,     // Level 3
    2000,     // Level 4
    3000,     // Level 5
    4000,     // Level 6
    5000,     // Level 7
    6500,     // Level 8
    8000,     // Level 9
    10000     // Level 10
  ];

  const index =
    Math.min(
      Math.max(currentLevel - 1, 0),
      limits.length - 1
    );

  return limits[index];
}


function getEnergyUpgradeCost(level) {

  const currentLevel =
    Number(level) || 1;

  const costs = [
    5000,       // 1 -> 2
    15000,      // 2 -> 3
    40000,      // 3 -> 4
    100000,     // 4 -> 5
    250000,     // 5 -> 6
    600000,     // 6 -> 7
    1500000,    // 7 -> 8
    3500000,    // 8 -> 9
    8000000     // 9 -> 10
  ];

  if (currentLevel >= MAX_ENERGY_LEVEL) {
    return 0;
  }

  const index =
    Math.min(
      Math.max(currentLevel - 1, 0),
      costs.length - 1
    );

  return costs[index];
}


const REFERRER_REFERRAL_BONUS = 100000;
const INVITED_REFERRAL_BONUS = 50000;



/* =====================================================
   SUBSCRIPTION CACHE
===================================================== */

const subscriptionCache = new Map();

const SUB_CACHE_MS = 60 * 1000;

async function isSubscribed(telegramId) {
  try {
    const member = await bot.telegram.getChatMember(
      REQUIRED_CHANNEL,
      telegramId
    );

    return (
      ["creator", "administrator", "member"].includes(
        member.status
      ) ||
      (
        member.status === "restricted" &&
        member.is_member === true
      )
    );

  } catch (error) {
    console.error(
      "Subscription check failed:",
      error.response?.description ||
      error.description ||
      error.message
    );

    throw error;
  }
}

async function isSubscribedCached(
  telegramId,
  force = false
) {
  const key = String(telegramId);
  const cached = subscriptionCache.get(key);

  if (
    !force &&
    cached &&
    Date.now() - cached.checkedAt < SUB_CACHE_MS
  ) {
    return cached.value;
  }

  try {
    const value = await isSubscribed(telegramId);

    // Faqat obuna borligi tasdiqlansa keshga saqlaymiz.
    // Obuna yo‘q degan natija 60 soniya davomida noto‘g‘ri
    // bloklab qo‘ymasligi uchun false natijani saqlamaymiz.
    if (value) {
      subscriptionCache.set(key, {
        value: true,
        checkedAt: Date.now()
      });
    } else {
      subscriptionCache.delete(key);
    }

    return value;

  } catch (error) {
    // Tekshiruvda xato bo‘lsa, noto‘g‘ri
    // natijani keshga saqlamaymiz.
    subscriptionCache.delete(key);
    throw error;
  }
}
 

/* =====================================================
   DATABASE
===================================================== */

async function initDatabase() {

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,

      telegram_id BIGINT UNIQUE NOT NULL,

      username TEXT,
      first_name TEXT,
      photo_url TEXT,

      balance NUMERIC DEFAULT 0,

      energy INTEGER DEFAULT 500,
      max_energy INTEGER DEFAULT 500,

      tap_level INTEGER DEFAULT 1,
      energy_level INTEGER DEFAULT 1,

      referrals INTEGER DEFAULT 0,

      referred_by BIGINT,

      league_level INTEGER DEFAULT 1,

      daily_claimed_at TIMESTAMP,
      daily_streak_day INTEGER DEFAULT 0,

      energy_updated_at TIMESTAMP,

      blocked BOOLEAN DEFAULT FALSE,

      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const columns = [
    ["username", "TEXT"],
    ["first_name", "TEXT"],
    ["photo_url", "TEXT"],
    ["balance", "NUMERIC DEFAULT 0"],
    ["energy", "INTEGER DEFAULT 500"],
    ["max_energy", "INTEGER DEFAULT 500"],
    ["tap_level", "INTEGER DEFAULT 1"],
    ["energy_level", "INTEGER DEFAULT 1"],
    ["referrals", "INTEGER DEFAULT 0"],
    ["referred_by", "BIGINT"],
    ["league_level", "INTEGER DEFAULT 1"],
    ["daily_claimed_at", "TIMESTAMP"],
    ["daily_streak_day", "INTEGER DEFAULT 0"],
    ["energy_updated_at", "TIMESTAMP"],
    ["blocked", "BOOLEAN DEFAULT FALSE"],
    ["created_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP"],
    ["updated_at", "TIMESTAMP DEFAULT CURRENT_TIMESTAMP"]
  ];

  for (const [name, type] of columns) {
    await pool.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS ${name} ${type}
    `);
  }

  // Adsgram Turbo rewards and daily rewarded-ad limit.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS adsgram_turbo (
      telegram_id BIGINT PRIMARY KEY,
      reward_date DATE NOT NULL DEFAULT CURRENT_DATE,
      ads_watched INTEGER NOT NULL DEFAULT 0,
      turbo_until TIMESTAMPTZ
    )
  `);

  // =========================
  // CLANS
  // =========================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS clans (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id BIGINT NOT NULL,
      photo TEXT,
      total_coins NUMERIC NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS clans_name_lower_idx
    ON clans (LOWER(name))
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS clans_total_idx
    ON clans (total_coins DESC)
  `);

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS clan_id INTEGER
  `);

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS clan_earned NUMERIC NOT NULL DEFAULT 0
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS users_clan_idx
    ON users (clan_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS clan_member_daily (
      clan_id INTEGER NOT NULL,
      telegram_id BIGINT NOT NULL,
      day DATE NOT NULL,
      earned NUMERIC NOT NULL DEFAULT 0,
      PRIMARY KEY (clan_id, telegram_id, day)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS clan_member_daily_day_idx
    ON clan_member_daily (clan_id, day)
  `);

  await pool.query(`
    DELETE FROM clan_member_daily
    WHERE day < (NOW() AT TIME ZONE 'Asia/Tashkent')::date - 40
  `);

  // Balans qaysi joyda oshsa ham (tap, daily, ads, referral...),
  // o'sgan qism avtomatik klanning umumiy coiniga qo'shiladi.
  // Sarflash (upgrade) klan coinini kamaytirmaydi.
  await pool.query(`
    CREATE OR REPLACE FUNCTION uz_clan_earn() RETURNS trigger AS $$
    BEGIN
      IF NEW.clan_id IS NOT NULL
         AND NEW.clan_id IS NOT DISTINCT FROM OLD.clan_id
         AND NEW.balance > OLD.balance THEN

        NEW.clan_earned :=
          COALESCE(OLD.clan_earned, 0) + (NEW.balance - OLD.balance);

        UPDATE clans
        SET total_coins = total_coins + (NEW.balance - OLD.balance)
        WHERE id = NEW.clan_id;

        INSERT INTO clan_member_daily (clan_id, telegram_id, day, earned)
        VALUES (
          NEW.clan_id,
          NEW.telegram_id,
          (NOW() AT TIME ZONE 'Asia/Tashkent')::date,
          NEW.balance - OLD.balance
        )
        ON CONFLICT (clan_id, telegram_id, day)
        DO UPDATE SET earned = clan_member_daily.earned + EXCLUDED.earned;
      END IF;

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `);

  await pool.query(`DROP TRIGGER IF EXISTS uz_clan_earn_trg ON users`);

  await pool.query(`
    CREATE TRIGGER uz_clan_earn_trg
    BEFORE UPDATE OF balance ON users
    FOR EACH ROW
    EXECUTE FUNCTION uz_clan_earn()
  `);

  // =========================
  // LEVEL LIMITS
  // =========================

  // Eski 11, 12 va undan yuqori Tap level
  // foydalanuvchilarni 10 ga tushiramiz.
  await pool.query(`
    UPDATE users
    SET tap_level = ${MAX_TAP_LEVEL}
    WHERE tap_level IS NULL
       OR tap_level > ${MAX_TAP_LEVEL}
  `);

  await pool.query(`
    UPDATE users
    SET tap_level = 1
    WHERE tap_level < 1
  `);

  // Eski 11, 12 va undan yuqori Energy level
  // foydalanuvchilarni 10 ga tushiramiz.
  await pool.query(`
    UPDATE users
    SET energy_level = ${MAX_ENERGY_LEVEL}
    WHERE energy_level IS NULL
       OR energy_level > ${MAX_ENERGY_LEVEL}
  `);

  await pool.query(`
    UPDATE users
    SET energy_level = 1
    WHERE energy_level < 1
  `);

  // Har bir Energy level uchun to'g'ri max energy.
  for (let level = 1; level <= MAX_ENERGY_LEVEL; level++) {

    const maxEnergy =
      getMaxEnergy(level);

    await pool.query(
      `
      UPDATE users
      SET max_energy = $1
      WHERE energy_level = $2
      `,
      [
        maxEnergy,
        level
      ]
    );
  }

  await pool.query(`
    UPDATE users
    SET max_energy = 500
    WHERE max_energy IS NULL
       OR max_energy < 1
  `);

  await pool.query(`
    UPDATE users
    SET energy = LEAST(
      GREATEST(COALESCE(energy, 0), 0),
      GREATEST(COALESCE(max_energy, 500), 500)
    )
  `);

  await pool.query(`
    UPDATE users
    SET league_level = 1
    WHERE league_level IS NULL
       OR league_level < 1
  `);

  await pool.query(`
    UPDATE users
    SET energy_updated_at =
      COALESCE(
        energy_updated_at,
        updated_at,
        CURRENT_TIMESTAMP
      )
    WHERE energy_updated_at IS NULL
  `);

  await pool.query(`
    UPDATE users
    SET blocked = FALSE
    WHERE blocked IS NULL
  `);

  for (const league of LEAGUES) {
    await pool.query(
      `
      UPDATE users
      SET league_level =
        GREATEST(
          COALESCE(league_level, 1),
          $1
        )
      WHERE balance >= $2
      `,
      [
        league.level,
        league.min
      ]
    );
  }

  console.log("Database initialized");
}


/* =====================================================
   TELEGRAM INIT DATA
===================================================== */

function validateInitData(initData) {

  if (!initData || !BOT_TOKEN) {
    return null;
  }

  try {

    const params =
      new URLSearchParams(initData);

    const hash =
      params.get("hash");

    if (!hash) {
      return null;
    }

    params.delete("hash");

    const dataCheckString =
      Array.from(params.entries())
        .sort(([a], [b]) =>
          a.localeCompare(b)
        )
        .map(
          ([key, value]) =>
            `${key}=${value}`
        )
        .join("\n");

    const secretKey =
      crypto
        .createHmac(
          "sha256",
          "WebAppData"
        )
        .update(BOT_TOKEN)
        .digest();

    const calculatedHash =
      crypto
        .createHmac(
          "sha256",
          secretKey
        )
        .update(dataCheckString)
        .digest("hex");

    if (
      calculatedHash.length !==
      hash.length
    ) {
      return null;
    }

    if (
      !crypto.timingSafeEqual(
        Buffer.from(calculatedHash),
        Buffer.from(hash)
      )
    ) {
      return null;
    }

    const userString =
      params.get("user");

    if (!userString) {
      return null;
    }

    return JSON.parse(userString);

  } catch (error) {

    console.error(
      "initData validation:",
      error.message
    );

    return null;
  }
}


/* =====================================================
   USER
===================================================== */

async function createOrUpdateUser(
  telegramUser,
  client = pool
) {

  const telegramId =
    telegramUser.id;

  const result =
    await client.query(
      `
      INSERT INTO users (
        telegram_id,
        username,
        first_name,
        photo_url,
        balance,
        energy,
        max_energy,
        tap_level,
        energy_level,
        referrals,
        league_level,
        energy_updated_at,
        blocked
      )

      VALUES (
        $1,
        $2,
        $3,
        $4,
        0,
        500,
        500,
        1,
        1,
        0,
        1,
        CURRENT_TIMESTAMP,
        FALSE
      )

      ON CONFLICT (telegram_id)

      DO UPDATE SET
        username = EXCLUDED.username,

        first_name =
          EXCLUDED.first_name,

        photo_url =
          COALESCE(
            EXCLUDED.photo_url,
            users.photo_url
          ),

        updated_at =
          CURRENT_TIMESTAMP

      RETURNING *
      `,
      [
        telegramId,
        telegramUser.username || null,
        telegramUser.first_name || "Player",
        telegramUser.photo_url || null
      ]
    );

  return result.rows[0];
}


/* =====================================================
   ENERGY REGENERATION
===================================================== */

async function regenerateEnergy(client, user) {
  let energy = Number(user.energy || 0);
  const maxEnergy = Number(user.max_energy || 500);

  if (energy >= maxEnergy) {
    return {
      energy: maxEnergy,
      energyUpdatedAt: user.energy_updated_at || new Date()
    };
  }

  const lastUpdate = new Date(
    user.energy_updated_at ||
    user.updated_at ||
    Date.now()
  );

  const now = Date.now();

  // Har 500 millisekundda +1 energiya
  const elapsedIntervals = Math.floor(
    (now - lastUpdate.getTime()) / 500
  );

  if (elapsedIntervals <= 0) {
    return {
      energy,
      energyUpdatedAt: lastUpdate
    };
  }

  const newEnergy = Math.min(
    maxEnergy,
    energy + elapsedIntervals
  );

  // Qolgan millisekundlarni yo'qotmaymiz
  const newTimestamp = new Date(
    lastUpdate.getTime() +
    (newEnergy - energy) * 500
  );

  await client.query(
    `
      UPDATE users
      SET
        energy = $2,
        energy_updated_at = $3,
        updated_at = CURRENT_TIMESTAMP
      WHERE telegram_id = $1
    `,
    [
      user.telegram_id,
      newEnergy,
      newTimestamp
    ]
  );

  return {
    energy: newEnergy,
    energyUpdatedAt: newTimestamp
  };
}


/* =====================================================
   FORMAT USER
===================================================== */

function formatUser(
  user,
  rank = null
) {

  const league =
    getLeagueByLevel(
      Number(
        user.league_level || 1
      )
    );

  const tapLevel =
    Math.min(
      Math.max(
        Number(user.tap_level || 1),
        1
      ),
      MAX_TAP_LEVEL
    );

  const energyLevel =
    Math.min(
      Math.max(
        Number(user.energy_level || 1),
        1
      ),
      MAX_ENERGY_LEVEL
    );

  const maxEnergy =
    getMaxEnergy(energyLevel);

  return {

    telegramId:
      String(user.telegram_id),

    username:
      user.username || "",

    firstName:
      user.first_name || "Player",

    photoUrl:
      user.photo_url || null,

    balance:
      Number(user.balance || 0),

    energy:
      Math.min(
        Number(user.energy || 0),
        maxEnergy
      ),

    maxEnergy,

    energyUpdatedAt:
      user.energy_updated_at
        ? new Date(
            user.energy_updated_at
          ).toISOString()
        : new Date().toISOString(),

    tapLevel,

    power:
      tapLevel,

    energyLevel,

    referrals:
      Number(user.referrals || 0),

    league: {
      level: league.level,
      name: league.name,
      icon: league.icon,
      min: league.min
    },

    rank,

    upgrades: {

      tap: {
        level:
          tapLevel,

        cost:
          getTapUpgradeCost(
            tapLevel
          )
      },

      energy: {
        level:
          energyLevel,

        max:
          maxEnergy,

        cost:
          getEnergyUpgradeCost(
            energyLevel
          )
      }
    }
  };
}


/* =====================================================
   AUTHENTICATION
===================================================== */

async function getAuthenticatedUser(
  initData,
  useCache = true
) {

  const telegramUser =
    validateInitData(initData);

  if (!telegramUser) {
    return null;
  }

  const subscribed =
    await isSubscribedCached(
      telegramUser.id,
      !useCache
    );

  if (!subscribed) {
    return {
      telegramUser,
      subscribed: false,
      user: null
    };
  }

  const user =
    await createOrUpdateUser(
      telegramUser
    );

  if (user.blocked) {
    return {
      telegramUser,
      subscribed: true,
      user: null,
      blocked: true
    };
  }

  return {
    telegramUser,
    subscribed: true,
    user,
    blocked: false
  };
}


/* =====================================================
   REFERRALS
===================================================== */

async function processReferral(
  newUserId,
  referrerId
) {

  if (!referrerId) {
    return false;
  }

  const newId =
    String(newUserId);

  const refId =
    String(referrerId);

  if (newId === refId) {
    return false;
  }

  const client =
    await pool.connect();

  try {

    await client.query("BEGIN");

    const newUserResult =
      await client.query(
        `
        SELECT *
        FROM users
        WHERE telegram_id = $1
        FOR UPDATE
        `,
        [newId]
      );

    if (!newUserResult.rows.length) {
      await client.query("ROLLBACK");
      return false;
    }

    const newUser =
      newUserResult.rows[0];

    if (
      newUser.referred_by ||
      newUser.blocked
    ) {
      await client.query("ROLLBACK");
      return false;
    }

    const referrerResult =
      await client.query(
        `
        SELECT *
        FROM users
        WHERE telegram_id = $1
        FOR UPDATE
        `,
        [refId]
      );

    if (
      !referrerResult.rows.length ||
      referrerResult.rows[0].blocked
    ) {
      await client.query("ROLLBACK");
      return false;
    }

    await client.query(
      `
      UPDATE users
      SET
        balance = balance + $2,
        referred_by = $3,
        updated_at = CURRENT_TIMESTAMP
      WHERE telegram_id = $1
      `,
      [
        newId,
        INVITED_REFERRAL_BONUS,
        refId
      ]
    );

    await client.query(
      `
      UPDATE users
      SET
        balance = balance + $2,
        referrals = referrals + 1,
        updated_at = CURRENT_TIMESTAMP
      WHERE telegram_id = $1
      `,
      [
        refId,
        REFERRER_REFERRAL_BONUS
      ]
    );

    const updatedNew =
      await client.query(
        `
        SELECT *
        FROM users
        WHERE telegram_id = $1
        `,
        [newId]
      );

    const updatedRef =
      await client.query(
        `
        SELECT *
        FROM users
        WHERE telegram_id = $1
        `,
        [refId]
      );

    await updatePermanentLeague(
      client,
      newId,
      updatedNew.rows[0].balance,
      updatedNew.rows[0].league_level
    );

    await updatePermanentLeague(
      client,
      refId,
      updatedRef.rows[0].balance,
      updatedRef.rows[0].league_level
    );

    await client.query("COMMIT");

    return true;

  } catch (error) {

    await client.query("ROLLBACK");

    console.error(
      "Referral error:",
      error.message
    );

    return false;

  } finally {
    client.release();
  }
}


/* =====================================================
   BOT START
===================================================== */

bot.start(
  async (ctx) => {

    try {

      const telegramUser =
        ctx.from;

      // Deep-link payloadni obuna tekshiruvidan OLDIN olamiz.
      // Aks holda yangi odam avval kanalga obuna bo'lmasa,
      // Telegram /start payload yo'qolib, referral hisoblanmay qolardi.
      const payload =
        ctx.startPayload || "";

      const referrerId =
        payload.startsWith("ref_")
          ? payload.substring(4)
          : null;

      // Foydalanuvchini avval bazaga yozamiz, so'ng referralni
      // bir martalik tranzaksiya bilan qayd qilamiz.
      const user =
        await createOrUpdateUser(
          telegramUser
        );

      if (user.blocked) {
        await ctx.reply(
          "🚫 Sizning UZCOIN akkauntingiz bloklangan."
        );
        return;
      }

      if (referrerId) {
        await processReferral(
          telegramUser.id,
          referrerId
        );
      }

      // Klan taklif havolasi: ?start=clan_ID
      if (payload.startsWith("clan_")) {
        await joinClanById(
          telegramUser.id,
          payload.substring(5)
        ).catch((e) => console.error("clan invite:", e));
      }

      const subscribed =
        await isSubscribed(
          telegramUser.id
        );

      if (!subscribed) {

        await ctx.reply(
          `
📢 <b>UZCOIN</b>

O‘yinni boshlash uchun avval rasmiy kanalimizga obuna bo‘ling.

Keyin <b>✅ Tekshirish</b> tugmasini bosing.
          `,
          {
            parse_mode: "HTML",

            ...Markup.inlineKeyboard([
              [
                Markup.button.url(
                  "📢 Kanalga obuna bo‘lish",
                  CHANNEL_URL
                )
              ],
              [
                Markup.button.callback(
                  "✅ Tekshirish",
                  "check_subscription"
                )
              ]
            ])
          }
        );

        return;
      }

      const buttons = [
        [
          Markup.button.webApp(
            "🚀 Open UZCOIN",
            PUBLIC_URL
          )
        ]
      ];

      if (
        ADMIN_ID &&
        String(telegramUser.id) === ADMIN_ID
      ) {

        buttons.push([
          Markup.button.webApp(
            "🛠 Admin Panel",
            `${PUBLIC_URL}/admin.html`
          )
        ]);

      }

      await ctx.reply(
        `
🪙 <b>UZCOIN</b>

Xush kelibsiz, ${
          telegramUser.first_name ||
          "Player"
        }!
        `,
        {
          parse_mode: "HTML",

          ...Markup.inlineKeyboard(
            buttons
          )
        }
      );

    } catch (error) {

      console.error(
        "/start error:",
        error
      );

      await ctx.reply(
        "Xatolik yuz berdi. Keyinroq qayta urinib ko‘ring."
      );
    }
  }
);


/* =====================================================
   ADMIN BROADCAST
===================================================== */

const broadcastSessions = new Map();

function isBotAdmin(ctx) {
  if (!ADMIN_ID) return false;
  return String(ctx.from.id) === ADMIN_ID;
}


/* =========================
   START BROADCAST
========================= */

bot.command("broadcast", async (ctx) => {

  try {

    if (!isBotAdmin(ctx)) {
      return;
    }

    broadcastSessions.set(
      String(ctx.from.id),
      {
        step: "photo"
      }
    );

    await ctx.reply(
      `
📢 <b>UZCOIN BROADCAST</b>

🖼 Rasmni yuboring.

Agar rasmsiz xabar yubormoqchi bo‘lsangiz:
<b>/skip</b>
      `,
      {
        parse_mode: "HTML"
      }
    );

  } catch (error) {

    console.error(
      "Broadcast start error:",
      error
    );

  }

});


/* =========================
   PHOTO
========================= */

bot.on("photo", async (ctx) => {

  try {

    if (!isBotAdmin(ctx)) {
      return;
    }

    const adminId =
      String(ctx.from.id);

    const session =
      broadcastSessions.get(adminId);

    if (!session) {
      return;
    }

    if (
      session.step !== "photo"
    ) {
      return;
    }

    const photos =
      ctx.message.photo;

    const largestPhoto =
      photos[
        photos.length - 1
      ];

    session.photo =
      largestPhoto.file_id;

    session.step =
      "text";

    broadcastSessions.set(
      adminId,
      session
    );

    await ctx.reply(
      `
✅ Rasm qabul qilindi.

✍️ Endi xabar matnini yuboring.
      `,
      {
        parse_mode: "HTML"
      }
    );

  } catch (error) {

    console.error(
      "Broadcast photo error:",
      error
    );

  }

});


/* =========================
   SKIP PHOTO
========================= */

bot.command("skip", async (ctx) => {

  try {

    if (!isBotAdmin(ctx)) {
      return;
    }

    const adminId =
      String(ctx.from.id);

    const session =
      broadcastSessions.get(adminId);

    if (!session) {
      return;
    }

    if (
      session.step !== "photo"
    ) {
      return;
    }

    session.photo = null;

    session.step =
      "text";

    broadcastSessions.set(
      adminId,
      session
    );

    await ctx.reply(
      "✍️ Endi xabar matnini yuboring."
    );

  } catch (error) {

    console.error(
      "Broadcast skip error:",
      error
    );

  }

});


/* =========================
   ALL BROADCAST TEXT STEPS
========================= */

bot.on("text", async (ctx, next) => {

  try {

    if (!isBotAdmin(ctx)) {
      return next();
    }

    const adminId =
      String(ctx.from.id);

    const session =
      broadcastSessions.get(adminId);

    if (!session) {
      return next();
    }

    const text =
      ctx.message.text.trim();

    if (text.startsWith("/")) {
      return next();
    }


    /* =========================
       1. MESSAGE TEXT
    ========================= */

    if (session.step === "text") {

      session.text = text;
      session.step = "button";

      broadcastSessions.set(
        adminId,
        session
      );

      await ctx.reply(
        `🔘 <b>Tugma qo‘shamizmi?</b>

Ha yoki yo‘q deb yozing.

Masalan:
<b>ha</b>
yoki
<b>yo‘q</b>`,
        {
          parse_mode: "HTML"
        }
      );

      return;
    }


    /* =========================
       2. BUTTON YES / NO
    ========================= */

    if (session.step === "button") {

      const answer =
        text.toLowerCase();

      if (
        answer === "ha" ||
        answer === "yes"
      ) {

        session.step =
          "button_name";

        broadcastSessions.set(
          adminId,
          session
        );

        await ctx.reply(
          `🔘 Tugmada ko‘rinadigan nomni yuboring.

Masalan:
🎮 UZCOIN'ni ochish`
        );

        return;
      }


      if (
        answer === "yo'q" ||
        answer === "yo‘q" ||
        answer === "yoq" ||
        answer === "no"
      ) {

        session.button = null;
        session.step = "preview";

        broadcastSessions.set(
          adminId,
          session
        );

        await showBroadcastPreview(
          ctx,
          session
        );

        return;
      }


      await ctx.reply(
        "❗ Faqat <b>ha</b> yoki <b>yo‘q</b> deb yozing.",
        {
          parse_mode: "HTML"
        }
      );

      return;
    }


    /* =========================
       3. BUTTON NAME
    ========================= */

    if (session.step === "button_name") {

      session.buttonName = text;
      session.step = "button_url";

      broadcastSessions.set(
        adminId,
        session
      );

      await ctx.reply(
        `🔗 Endi tugma ochadigan linkni yuboring.

Masalan:
https://t.me/UZCoinTapBot`
      );

      return;
    }


    /* =========================
       4. BUTTON URL
    ========================= */

    if (session.step === "button_url") {

      const url = text;

      if (
        !/^https?:\/\/\S+$/i.test(url)
      ) {

        await ctx.reply(
          `❌ Link noto‘g‘ri.

https:// bilan boshlanadigan link yuboring.`
        );

        return;
      }

      session.button = {
        text: session.buttonName,
        url: url
      };

      session.step = "preview";

      broadcastSessions.set(
        adminId,
        session
      );

      await showBroadcastPreview(
        ctx,
        session
      );

      return;
    }

    return next();

  } catch (error) {

    console.error(
      "Broadcast text steps error:",
      error
    );

    return next();
  }

});


/* =========================
   PREVIEW
========================= */

async function showBroadcastPreview(
  ctx,
  session
) {

  const keyboard = [];

  if (session.button) {

    keyboard.push([
      Markup.button.webApp(
        session.button.text,
        "https://uzcoin.onrender.com"
      )
    ]);

  }

  keyboard.push([
    Markup.button.callback(
      "✅ YUBORISH",
      "broadcast_send"
    ),
    Markup.button.callback(
      "❌ BEKOR QILISH",
      "broadcast_cancel"
    )
  ]);

  const extra = {
    parse_mode: "HTML",
    ...Markup.inlineKeyboard(
      keyboard
    )
  };

  const previewText =
    `
📢 <b>BROADCAST PREVIEW</b>

${session.text}

━━━━━━━━━━━━━━

Yuqoridagi xabarni barcha foydalanuvchilarga yuborish uchun:

<b>✅ YUBORISH</b> tugmasini bosing.
    `;

  if (session.photo) {

    await ctx.replyWithPhoto(
      session.photo,
      {
        caption: previewText,
        ...extra
      }
    );

  } else {

    await ctx.reply(
      previewText,
      extra
    );

  }
}


/* =========================
   BROADCAST CANCEL
========================= */

bot.action("broadcast_cancel", async (ctx) => {

  if (!isBotAdmin(ctx)) return;

  const adminId =
    String(ctx.from.id);

  broadcastSessions.delete(adminId);

  await ctx.answerCbQuery(
    "Bekor qilindi ❌"
  );

  await ctx.reply(
    "❌ Broadcast bekor qilindi."
  );

});


/* =========================
   BROADCAST SEND
========================= */

bot.action("broadcast_send", async (ctx) => {

  if (!isBotAdmin(ctx)) return;

  const adminId =
    String(ctx.from.id);

  const session =
    broadcastSessions.get(adminId);

  if (!session || !session.text) {

    await ctx.answerCbQuery(
      "❌ Broadcast topilmadi."
    );

    return;
  }

  await ctx.answerCbQuery(
    "📤 Yuborish boshlandi..."
  );

  try {

    const result =
      await pool.query(`
        SELECT telegram_id
        FROM users
        WHERE blocked = false
      `);

    const users =
      result.rows;

    let sent = 0;
    let failed = 0;

    for (const user of users) {

      try {

        const keyboard = [];

        if (session.button) {

          keyboard.push([
            Markup.button.webApp(
              session.button.text,
              "https://uzcoin.onrender.com"
            )
          ]);

        }

        const extra =
          keyboard.length > 0
            ? Markup.inlineKeyboard(
                keyboard
              )
            : {};

        if (session.photo) {

          await bot.telegram.sendPhoto(
            user.telegram_id,
            session.photo,
            {
              caption: session.text,
              ...extra
            }
          );

        } else {

          await bot.telegram.sendMessage(
            user.telegram_id,
            session.text,
            extra
          );

        }

        sent++;

        await new Promise(
          resolve =>
            setTimeout(resolve, 50)
        );

      } catch (error) {

        failed++;

        console.error(
          "Broadcast user error:",
          user.telegram_id,
          error.message
        );

      }

    }

    broadcastSessions.delete(
      adminId
    );

    await ctx.reply(
      `📢 <b>BROADCAST YAKUNLANDI</b>

👥 Jami: <b>${users.length}</b>
✅ Yuborildi: <b>${sent}</b>
❌ Yuborilmadi: <b>${failed}</b>`,
      {
        parse_mode: "HTML"
      }
    );

  } catch (error) {

    console.error(
      "Broadcast send error:",
      error
    );

    await ctx.reply(
      "❌ Broadcast yuborishda xatolik yuz berdi."
    );

  }

});


/* =====================================================
   SUBSCRIPTION CALLBACK
===================================================== */

bot.action(
  "check_subscription",
  async (ctx) => {

    try {

      const telegramId =
        ctx.from.id;

      const subscribed =
        await isSubscribed(
          telegramId
        );

      subscriptionCache.set(
        String(telegramId),
        {
          value: subscribed,
          checkedAt: Date.now()
        }
      );

      if (!subscribed) {

        await ctx.answerCbQuery(
          "❌ Hali kanalga obuna bo‘lmagansiz.",
          {
            show_alert: true
          }
        );

        return;
      }

      const user =
        await createOrUpdateUser(
          ctx.from
        );

      if (user.blocked) {

        await ctx.answerCbQuery(
          "🚫 Akkauntingiz bloklangan.",
          {
            show_alert: true
          }
        );

        return;
      }

      await ctx.answerCbQuery(
        "✅ Obuna tasdiqlandi!"
      );

      await ctx.reply(
        "🎉 Tayyor! UZCOIN'ni oching.",
        Markup.inlineKeyboard([
          [
            Markup.button.webApp(
              "🪙 Open UZCOIN",
              PUBLIC_URL
            )
          ]
        ])
      );

    } catch (error) {

      console.error(
        "Callback error:",
        error
      );

      await ctx.answerCbQuery(
        "Xatolik yuz berdi.",
        {
          show_alert: true
        }
      );
    }
  }
);


/* =====================================================
   CHECK SUBSCRIPTION API
===================================================== */

app.post(
  "/api/check-subscription",
  async (req, res) => {

    try {

      const telegramUser =
        validateInitData(
          req.body.initData
        );

      if (!telegramUser) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      const subscribed =
        await isSubscribed(
          telegramUser.id
        );

      // Faqat tasdiqlangan obunani keshlaymiz.
      // False natija keyingi tekshiruvlarda qayta tekshiriladi.
      if (subscribed) {
        subscriptionCache.set(
          String(telegramUser.id),
          {
            value: true,
            checkedAt: Date.now()
          }
        );
      } else {
        subscriptionCache.delete(String(telegramUser.id));
      }

      if (subscribed) {

        const user =
          await createOrUpdateUser(
            telegramUser
          );

        if (user.blocked) {
          return res.json({
            subscribed: true,
            blocked: true
          });
        }
      }

      return res.json({
        subscribed,
        blocked: false
      });

    } catch (error) {

      console.error(
        "/api/check-subscription:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   ME
===================================================== */

app.post(
  "/api/me",
  async (req, res) => {

    try {

      const auth =
        await getAuthenticatedUser(
          req.body.initData,
          true
        );

      if (!auth) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      if (!auth.subscribed) {
        return res.status(403).json({
          error: "NOT_SUBSCRIBED"
        });
      }

      if (auth.blocked) {
        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      const client =
        await pool.connect();

      try {

        await client.query(
          `
          UPDATE users
          SET
            username = $2,
            first_name = $3,
            photo_url =
              COALESCE($4, photo_url),
            updated_at =
              CURRENT_TIMESTAMP
          WHERE telegram_id = $1
          `,
          [
            auth.telegramUser.id,
            auth.telegramUser.username || null,
            auth.telegramUser.first_name || "Player",
            auth.telegramUser.photo_url || null
          ]
        );

        let result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            `,
            [auth.telegramUser.id]
          );

        let user =
          result.rows[0];

        if (!user || user.blocked) {
          return res.status(403).json({
            error: "USER_BLOCKED"
          });
        }

        await regenerateEnergy(
          client,
          user
        );

        result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            `,
            [auth.telegramUser.id]
          );

        user =
          result.rows[0];

        await updatePermanentLeague(
          client,
          auth.telegramUser.id,
          user.balance,
          user.league_level
        );

        result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            `,
            [auth.telegramUser.id]
          );

        user =
          result.rows[0];

        const rankResult =
          await client.query(
            `
            SELECT COUNT(*) + 1 AS rank
            FROM users
            WHERE blocked = FALSE
              AND balance > $1
            `,
            [user.balance]
          );

        const turboStatus = await getTurboStatus(
          auth.telegramUser.id,
          client
        );

        return res.json({
          ...formatUser(
            user,
            Number(rankResult.rows[0].rank)
          ),
          ...turboStatus
        });

      } finally {
        client.release();
      }

    } catch (error) {

      console.error(
        "/api/me error:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   OLD USER API
===================================================== */

app.get(
  "/api/user/:telegramId",
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [req.params.telegramId]
        );

      if (!result.rows.length) {
        return res.status(404).json({
          error: "USER_NOT_FOUND"
        });
      }

      const user =
        result.rows[0];

      const rankResult =
        await pool.query(
          `
          SELECT COUNT(*) + 1 AS rank
          FROM users
          WHERE blocked = FALSE
            AND balance > $1
          `,
          [user.balance]
        );

      return res.json(
        formatUser(
          user,
          Number(
            rankResult.rows[0].rank
          )
        )
      );

    } catch (error) {

      console.error(
        "/api/user:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);

/* =====================================================
   ADSGRAM REWARDED TURBO
===================================================== */

async function getTurboStatus(telegramId, client = pool) {
  const result = await client.query(
    `
    SELECT
      CASE WHEN reward_date = CURRENT_DATE THEN ads_watched ELSE 0 END AS ads_watched,
      turbo_until,
      (turbo_until IS NOT NULL AND turbo_until > CURRENT_TIMESTAMP) AS turbo_active
    FROM adsgram_turbo
    WHERE telegram_id = $1
    `,
    [telegramId]
  );

  const row = result.rows[0] || {};
  const adsWatched = Number(row.ads_watched || 0);
  return {
    turboActive: row.turbo_active === true,
    turboUntil: row.turbo_until ? new Date(row.turbo_until).toISOString() : null,
    turboAdsUsed: adsWatched,
    turboAdsLeft: Math.max(0, TURBO_ADS_PER_DAY - adsWatched)
  };
}

// Adsgram calls this GET endpoint after a rewarded ad is completed.
// Configure the same secret in Render and in the Adsgram Reward URL.
app.get("/api/adsgram/reward", async (req, res) => {
  const suppliedSecret = String(req.query.key || "");
  const telegramId = String(req.query.userid || req.query.userId || "");

  if (!ADSGRAM_REWARD_SECRET) {
    return res.status(503).send("Reward endpoint is not configured");
  }

  const expected = Buffer.from(ADSGRAM_REWARD_SECRET);
  const supplied = Buffer.from(suppliedSecret);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return res.status(403).send("Forbidden");
  }

  if (!/^\d{5,20}$/.test(telegramId)) {
    return res.status(400).send("Invalid userid");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const userResult = await client.query(
      "SELECT telegram_id, blocked FROM users WHERE telegram_id = $1 FOR UPDATE",
      [telegramId]
    );

    if (!userResult.rows.length || userResult.rows[0].blocked) {
      await client.query("ROLLBACK");
      return res.status(404).send("User not found or blocked");
    }

    await client.query(
      `INSERT INTO adsgram_turbo (telegram_id, reward_date, ads_watched, turbo_until)
       VALUES ($1, CURRENT_DATE, 0, NULL)
       ON CONFLICT (telegram_id) DO NOTHING`,
      [telegramId]
    );

    const rewardResult = await client.query(
      "SELECT * FROM adsgram_turbo WHERE telegram_id = $1 FOR UPDATE",
      [telegramId]
    );
    const reward = rewardResult.rows[0];
    const usedToday = reward.reward_date &&
      new Date(reward.reward_date).toISOString().slice(0, 10) ===
      new Date().toISOString().slice(0, 10)
      ? Number(reward.ads_watched || 0)
      : 0;

    if (usedToday >= TURBO_ADS_PER_DAY) {
      await client.query("ROLLBACK");
      return res.status(429).send("Daily rewarded-ad limit reached");
    }

    await client.query(
      `UPDATE adsgram_turbo
       SET reward_date = CURRENT_DATE,
           ads_watched = $2,
           turbo_until = CURRENT_TIMESTAMP + ($3 * INTERVAL '1 second')
       WHERE telegram_id = $1`,
      [telegramId, usedToday + 1, TURBO_DURATION_SECONDS]
    );

    await client.query("COMMIT");
    return res.status(200).send("OK");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch (e) {}
    console.error("Adsgram reward callback:", error);
    return res.status(500).send("Server error");
  } finally {
    client.release();
  }
});

  /* =====================================================
   TAP
===================================================== */

app.post(
  "/api/tap",
  async (req, res) => {

    const client = await pool.connect();

    try {

      const telegramUser =
        validateInitData(req.body.initData);

      if (!telegramUser) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      const blockedResult =
        await client.query(
          `
          SELECT blocked
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      if (
        blockedResult.rows.length &&
        blockedResult.rows[0].blocked
      ) {
        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      const subscribed =
        await isSubscribedCached(telegramUser.id);

      if (!subscribed) {
        return res.status(403).json({
          error: "NOT_SUBSCRIBED"
        });
      }

      let taps =
        Math.floor(Number(req.body.taps || 0));

      if (taps <= 0) {
        return res.status(400).json({
          error: "INVALID_TAPS"
        });
      }

      taps = Math.min(taps, 100);

      await client.query("BEGIN");

      let result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          FOR UPDATE
          `,
          [telegramUser.id]
        );

      if (!result.rows.length) {

        await createOrUpdateUser(
          telegramUser,
          client
        );

        result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            FOR UPDATE
            `,
            [telegramUser.id]
          );
      }

      let user = result.rows[0];

      if (user.blocked) {
        await client.query("ROLLBACK");

        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      await regenerateEnergy(client, user);

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          FOR UPDATE
          `,
          [telegramUser.id]
        );

      user = result.rows[0];

      const availableEnergy =
        Number(user.energy || 0);

      const power =
        Math.min(
          Math.max(Number(user.tap_level || 1), 1),
          MAX_TAP_LEVEL
        );

      const turboStatus = await getTurboStatus(
        telegramUser.id,
        client
      );
      const turboActive = turboStatus.turboActive;

      // Turbo vaqtida har bir tap +100 coin beradi va energiya sarflamaydi.
      // Oddiy rejimda avvalgi Tap Level / energy qoidasi saqlanadi.
      const actualTaps = turboActive
        ? taps
        : Math.min(taps, Math.floor(availableEnergy / power));

      if (actualTaps <= 0) {

        await client.query("COMMIT");

        return res.json({
          earned: 0,
          taps: 0,
          user: formatUser(user)
        });
      }

      const earned = actualTaps * (turboActive ? TURBO_TAP_REWARD : power);
      const energyCost = turboActive ? 0 : actualTaps * power;

      await client.query(
        `
        UPDATE users
        SET
          balance = balance + $2,
          energy = energy - $3,
          -- Energiya to'liq bo'lgandagina vaqtni 'hozir'ga o'tkazamiz; aks holda
          -- tiklanish qoldig'i saqlanadi (tez tap qilganda server energiyani tiklashdan to'xtab qolmasin).
          energy_updated_at = CASE WHEN $3 > 0 AND energy >= max_energy THEN CURRENT_TIMESTAMP ELSE energy_updated_at END,
          updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = $1
        `,
        [
          telegramUser.id,
          earned,
          energyCost
        ]
      );

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      user = result.rows[0];

      await updatePermanentLeague(
        client,
        telegramUser.id,
        user.balance,
        user.league_level
      );

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      user = result.rows[0];

      await client.query("COMMIT");

      return res.json({
        earned,
        taps: actualTaps,
        turbo: await getTurboStatus(telegramUser.id, client),
        user: formatUser(user)
      });

    } catch (error) {

      try {
        await client.query("ROLLBACK");
      } catch (e) {}

      console.error(
        "/api/tap:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });

    } finally {
      client.release();
    }
  }
);


/* =====================================================
   UPGRADE
===================================================== */

app.post(
  "/api/upgrade",
  async (req, res) => {

    const client =
      await pool.connect();

    try {

      const telegramUser =
        validateInitData(
          req.body.initData
        );

      if (!telegramUser) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      const subscribed =
        await isSubscribedCached(
          telegramUser.id
        );

      if (!subscribed) {
        return res.status(403).json({
          error: "NOT_SUBSCRIBED"
        });
      }

      const blockedResult =
        await client.query(
          `
          SELECT blocked
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      if (
        blockedResult.rows.length &&
        blockedResult.rows[0].blocked
      ) {
        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      const type =
        req.body.type;

      if (
        type !== "tap" &&
        type !== "energy"
      ) {
        return res.status(400).json({
          error: "INVALID_UPGRADE"
        });
      }

      await client.query("BEGIN");

      let result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          FOR UPDATE
          `,
          [telegramUser.id]
        );

      if (!result.rows.length) {

        await createOrUpdateUser(
          telegramUser,
          client
        );

        result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            FOR UPDATE
            `,
            [telegramUser.id]
          );
      }

      let user =
        result.rows[0];

      if (user.blocked) {

        await client.query(
          "ROLLBACK"
        );

        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      await regenerateEnergy(
        client,
        user
      );

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          FOR UPDATE
          `,
          [telegramUser.id]
        );

      user =
        result.rows[0];

      const balance =
        Number(user.balance || 0);


      /* =================================================
         TAP UPGRADE
      ================================================= */

      if (type === "tap") {

        const level =
          Math.min(
            Math.max(
              Number(
                user.tap_level || 1
              ),
              1
            ),
            MAX_TAP_LEVEL
          );

        // =========================
        // MAX LEVEL = 10
        // =========================

        if (
          level >= MAX_TAP_LEVEL
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error: "MAX_LEVEL"
          });
        }

        const cost =
          getTapUpgradeCost(
            level
          );

        if (
          !cost ||
          cost <= 0
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error: "MAX_LEVEL"
          });
        }

        if (balance < cost) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error:
              "NOT_ENOUGH_BALANCE"
          });
        }

        const newLevel =
          level + 1;

        await client.query(
          `
          UPDATE users
          SET
            balance =
              balance - $2,

            tap_level =
              $3,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE telegram_id = $1
          `,
          [
            telegramUser.id,
            cost,
            newLevel
          ]
        );
      }


      /* =================================================
         ENERGY UPGRADE
      ================================================= */

      if (type === "energy") {

        const level =
          Math.min(
            Math.max(
              Number(
                user.energy_level || 1
              ),
              1
            ),
            MAX_ENERGY_LEVEL
          );

        // =========================
        // MAX LEVEL = 10
        // =========================

        if (
          level >= MAX_ENERGY_LEVEL
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error: "MAX_LEVEL"
          });
        }

        const cost =
          getEnergyUpgradeCost(
            level
          );

        if (
          !cost ||
          cost <= 0
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error: "MAX_LEVEL"
          });
        }

        if (balance < cost) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(400).json({
            error:
              "NOT_ENOUGH_BALANCE"
          });
        }

        const newLevel =
          level + 1;

        const newMax =
          getMaxEnergy(
            newLevel
          );

        await client.query(
          `
          UPDATE users
          SET
            balance =
              balance - $2,

            energy_level =
              $3,

            max_energy =
              $4,

            energy =
              $4,

            energy_updated_at =
              CURRENT_TIMESTAMP,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE telegram_id = $1
          `,
          [
            telegramUser.id,
            cost,
            newLevel,
            newMax
          ]
        );
      }


      /* =================================================
         UPDATE USER
      ================================================= */

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      user =
        result.rows[0];

      await updatePermanentLeague(
        client,
        telegramUser.id,
        user.balance,
        user.league_level
      );

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      user =
        result.rows[0];

      await client.query(
        "COMMIT"
      );

      return res.json({
        success: true,
        user:
          formatUser(user)
      });

    } catch (error) {

      try {
        await client.query(
          "ROLLBACK"
        );
      } catch (e) {}

      console.error(
        "/api/upgrade:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });

    } finally {
      client.release();
    }
  }
);


/* =====================================================
   DAILY
===================================================== */

app.post(
  "/api/daily",
  async (req, res) => {

    const client =
      await pool.connect();

    try {

      const telegramUser =
        validateInitData(
          req.body.initData
        );

      if (!telegramUser) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      const subscribed =
        await isSubscribedCached(
          telegramUser.id
        );

      if (!subscribed) {
        return res.status(403).json({
          error: "NOT_SUBSCRIBED"
        });
      }

      const blockedResult =
        await client.query(
          `
          SELECT blocked
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      if (
        blockedResult.rows.length &&
        blockedResult.rows[0].blocked
      ) {
        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      await client.query(
        "BEGIN"
      );

      let result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          FOR UPDATE
          `,
          [telegramUser.id]
        );

      if (!result.rows.length) {

        await createOrUpdateUser(
          telegramUser,
          client
        );

        result =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            FOR UPDATE
            `,
            [telegramUser.id]
          );
      }

      const user =
        result.rows[0];

      if (user.blocked) {

        await client.query(
          "ROLLBACK"
        );

        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      // One claim per calendar day. Consecutive days advance the
      // 7-day cycle; missing a day restarts it from day 1.
      const dayResult = await client.query(
        `
        SELECT
          CASE
            WHEN daily_claimed_at::date = CURRENT_DATE THEN 0
            WHEN daily_claimed_at::date = CURRENT_DATE - 1
              THEN (COALESCE(daily_streak_day, 0) % 7) + 1
            ELSE 1
          END AS next_day
        FROM users
        WHERE telegram_id = $1
        `,
        [telegramUser.id]
      );

      const nextDay = Number(dayResult.rows[0]?.next_day || 1);

      if (nextDay === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "ALREADY_CLAIMED"
        });
      }

      const dailyRewards = [
        1000,
        5000,
        15000,
        30000,
        50000,
        70000,
        100000
      ];
      const rewardAmount = dailyRewards[nextDay - 1];

      // Final database-level guard: even if the request is sent repeatedly
      // or two requests arrive at almost the same time, only one can claim.
      const claimResult = await client.query(
        `
        UPDATE users
        SET
          balance = balance + $2,
          daily_claimed_at = CURRENT_TIMESTAMP,
          daily_streak_day = $3,
          updated_at = CURRENT_TIMESTAMP
        WHERE telegram_id = $1
          AND (
            daily_claimed_at IS NULL
            OR daily_claimed_at::date <> CURRENT_DATE
          )
        RETURNING telegram_id
        `,
        [telegramUser.id, rewardAmount, nextDay]
      );

      if (!claimResult.rowCount) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "ALREADY_CLAIMED"
        });
      }

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      let updatedUser =
        result.rows[0];

      await updatePermanentLeague(
        client,
        telegramUser.id,
        updatedUser.balance,
        updatedUser.league_level
      );

      result =
        await client.query(
          `
          SELECT *
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      updatedUser =
        result.rows[0];

      await client.query(
        "COMMIT"
      );

      return res.json({
        success: true,
        reward: rewardAmount,
        day: nextDay,
        user:
          formatUser(updatedUser)
      });

    } catch (error) {

      try {
        await client.query(
          "ROLLBACK"
        );
      } catch (e) {}

      console.error(
        "/api/daily:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });

    } finally {
      client.release();
    }
  }
);


/* =====================================================
   REFERRAL API
===================================================== */

app.post(
  "/api/referral",
  async (req, res) => {

    try {

      const telegramUser =
        validateInitData(
          req.body.initData
        );

      if (!telegramUser) {
        return res.status(401).json({
          error: "INVALID_INIT_DATA"
        });
      }

      const subscribed =
        await isSubscribedCached(
          telegramUser.id
        );

      if (!subscribed) {
        return res.status(403).json({
          error: "NOT_SUBSCRIBED"
        });
      }

      const blockedResult =
        await pool.query(
          `
          SELECT blocked
          FROM users
          WHERE telegram_id = $1
          `,
          [telegramUser.id]
        );

      if (
        blockedResult.rows.length &&
        blockedResult.rows[0].blocked
      ) {
        return res.status(403).json({
          error: "USER_BLOCKED"
        });
      }

      const success =
        await processReferral(
          telegramUser.id,
          req.body.referrerId
        );

      return res.json({
        success
      });

    } catch (error) {

      console.error(
        "/api/referral:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   FRIENDS
===================================================== */

app.get(
  "/api/friends/:telegramId",
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            telegram_id,
            username,
            first_name,
            photo_url,
            balance,
            created_at

          FROM users

          WHERE referred_by = $1

          ORDER BY created_at DESC
          `,
          [req.params.telegramId]
        );

      return res.json(
        result.rows
      );

    } catch (error) {

      console.error(
        "/api/friends:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   RANK
===================================================== */

app.get(
  "/api/rank",
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            telegram_id,
            username,
            first_name,
            photo_url,
            balance,
            league_level,
            created_at

          FROM users

          WHERE blocked = FALSE

          ORDER BY
            balance DESC,
            created_at ASC

          LIMIT 100
          `
        );

      const users =
        result.rows.map(
          (user, index) => {

            const league =
              getLeagueByLevel(
                Number(
                  user.league_level || 1
                )
              );

            return {

              rank:
                index + 1,

              telegramId:
                String(
                  user.telegram_id
                ),

              username:
                user.username || "",

              firstName:
                user.first_name ||
                "Player",

              photoUrl:
                user.photo_url ||
                null,

              balance:
                Number(
                  user.balance || 0
                ),

              league: {
                name:
                  league.name,

                icon:
                  league.icon
              }
            };
          }
        );

      return res.json({
        users
      });

    } catch (error) {

      console.error(
        "/api/rank:",
        error
      );

      return res.status(500).json({
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   ADMIN STATS
===================================================== */

app.post(
  "/api/admin/stats",
  async (req, res) => {

    try {

      const { initData } =
        req.body;

      const admin =
        await getAdminFromInitData(
          initData
        );

      if (!admin) {
        return res.status(403).json({
          success: false,
          error: "Admin access denied"
        });
      }

      const usersResult =
        await pool.query(`
          SELECT
            COUNT(*)::int AS users,

            COALESCE(
              SUM(balance),
              0
            ) AS total_balance,

            COALESCE(
              SUM(referrals),
              0
            )::int AS total_referrals

          FROM users
        `);

      const todayResult =
        await pool.query(`
          SELECT COUNT(*)::int AS today_users
          FROM users
          WHERE created_at::date =
            CURRENT_DATE
        `);

      const row =
        usersResult.rows[0];

      return res.json({
        success: true,

        stats: {
          users:
            row.users,

          totalBalance:
            Number(
              row.total_balance || 0
            ),

          totalReferrals:
            row.total_referrals,

          todayUsers:
            todayResult.rows[0].today_users
        }
      });

    } catch (error) {

      console.error(
        "Admin stats error:",
        error
      );

      return res.status(500).json({
        success: false,
        error: "Server error"
      });
    }
  }
);


/* =====================================================
   ADMIN USERS SEARCH
===================================================== */

app.post(
  "/api/admin/users",
  async (req, res) => {

    try {

      const {
        initData,
        search = ""
      } = req.body;

      const admin =
        await getAdminFromInitData(
          initData
        );

      if (!admin) {
        return res.status(403).json({
          success: false,
          error: "Admin access denied"
        });
      }

      const q =
        String(search).trim();

      let result;

      if (!q) {

        result =
          await pool.query(`
            SELECT
              telegram_id,
              username,
              first_name,
              balance,
              energy,
              max_energy,
              tap_level,
              energy_level,
              referrals,
              league_level,
              blocked,
              created_at

            FROM users

            ORDER BY balance DESC

            LIMIT 100
          `);

      } else {

        result =
          await pool.query(
            `
            SELECT
              telegram_id,
              username,
              first_name,
              balance,
              energy,
              max_energy,
              tap_level,
              energy_level,
              referrals,
              league_level,
              blocked,
              created_at

            FROM users

            WHERE
              telegram_id::text ILIKE $1
              OR username ILIKE $1
              OR first_name ILIKE $1

            ORDER BY balance DESC

            LIMIT 100
            `,
            [`%${q}%`]
          );
      }

      return res.json({
        success: true,
        users: result.rows
      });

    } catch (error) {

      console.error(
        "Admin users error:",
        error
      );

      return res.status(500).json({
        success: false,
        error: "Server error"
      });
    }
  }
);


/* =====================================================
   ADMIN USER BALANCE UPDATE
===================================================== */

app.post(
  "/api/admin/user/update",
  async (req, res) => {

    try {

      const {
        initData,
        telegramId,
        balanceChange
      } = req.body;

      const admin =
        await getAdminFromInitData(
          initData
        );

      if (!admin) {
        return res.status(403).json({
          success: false,
          error: "Admin access denied"
        });
      }

      if (!telegramId) {
        return res.status(400).json({
          success: false,
          error: "telegramId required"
        });
      }

      const change =
        Number(balanceChange);

      if (!Number.isFinite(change)) {
        return res.status(400).json({
          success: false,
          error: "Invalid balanceChange"
        });
      }

      const client =
        await pool.connect();

      try {

        await client.query(
          "BEGIN"
        );

        const userResult =
          await client.query(
            `
            SELECT *
            FROM users
            WHERE telegram_id = $1
            FOR UPDATE
            `,
            [telegramId]
          );

        if (
          userResult.rows.length === 0
        ) {

          await client.query(
            "ROLLBACK"
          );

          return res.status(404).json({
            success: false,
            error: "User not found"
          });
        }

        const user =
          userResult.rows[0];

        const oldBalance =
          Number(
            user.balance || 0
          );

        const newBalance =
          Math.max(
            0,
            oldBalance + change
          );

        const newLeague =
          getLeagueFromBalance(
            newBalance
          );

        await client.query(
          `
          UPDATE users
          SET
            balance = $1,

            league_level =
              GREATEST(
                league_level,
                $2
              ),

            updated_at =
              CURRENT_TIMESTAMP

          WHERE telegram_id = $3
          `,
          [
            newBalance,
            newLeague.level,
            telegramId
          ]
        );

        await client.query(
          "COMMIT"
        );

        return res.json({
          success: true,
          telegramId,
          oldBalance,
          newBalance,
          change
        });

      } catch (error) {

        await client.query(
          "ROLLBACK"
        );

        throw error;

      } finally {
        client.release();
      }

    } catch (error) {

      console.error(
        "Admin update error:",
        error
      );

      return res.status(500).json({
        success: false,
        error: "Server error"
      });
    }
  }
);


/* =====================================================
   ADMIN BLOCK / UNBLOCK
===================================================== */

app.post(
  "/api/admin/user/block",
  async (req, res) => {

    try {

      const {
        initData,
        telegramId,
        blocked
      } = req.body;

      const admin =
        await getAdminFromInitData(
          initData
        );

      if (!admin) {
        return res.status(403).json({
          success: false,
          error: "Admin access denied"
        });
      }

      if (!telegramId) {
        return res.status(400).json({
          success: false,
          error: "telegramId required"
        });
      }

      let newBlocked;

      if (
        blocked === true ||
        blocked === "true" ||
        blocked === 1 ||
        blocked === "1"
      ) {
        newBlocked = true;
      } else {
        newBlocked = false;
      }

      const result =
        await pool.query(
          `
          UPDATE users

          SET
            blocked = $1,
            updated_at =
              CURRENT_TIMESTAMP

          WHERE telegram_id = $2

          RETURNING
            telegram_id,
            username,
            first_name,
            blocked
          `,
          [
            newBlocked,
            telegramId
          ]
        );

      if (
        result.rows.length === 0
      ) {
        return res.status(404).json({
          success: false,
          error: "User not found"
        });
      }

      return res.json({
        success: true,
        user: result.rows[0]
      });

    } catch (error) {

      console.error(
        "/api/admin/user/block:",
        error
      );

      return res.status(500).json({
        success: false,
        error: "SERVER_ERROR"
      });
    }
  }
);


/* =====================================================
   LEAGUES
===================================================== */

app.get(
  "/api/leagues",
  (req, res) => {

    res.json({
      leagues: LEAGUES
    });
  }
);


/* =====================================================
   CLANS
===================================================== */

const CLAN_NAME_MIN = 3;
const CLAN_NAME_MAX = 20;
const CLAN_PHOTO_MAX_CHARS = 150000;

function clanPhotoUrl(row) {
  if (!row.has_photo) return null;
  const v = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  return `/api/clan/photo/${row.id}?v=${v}`;
}

function formatClan(row, extra = {}) {
  const total = Number(row.total_coins || 0);
  const league = getClanLeague(total);

  return {
    id: Number(row.id),
    name: row.name,
    photoUrl: clanPhotoUrl(row),
    totalCoins: total,
    members: Number(row.members || 0),
    league: { level: league.level, name: league.name, icon: league.icon },
    ...extra
  };
}

async function joinClanById(telegramId, clanId) {
  const id = Number(clanId);
  if (!Number.isInteger(id) || id <= 0) return false;

  const result = await pool.query(
    `
    UPDATE users
    SET clan_id = $2, clan_earned = 0
    WHERE telegram_id = $1
      AND clan_id IS NULL
      AND EXISTS (SELECT 1 FROM clans WHERE id = $2)
    RETURNING telegram_id
    `,
    [telegramId, id]
  );

  return result.rows.length > 0;
}

async function clanAuth(req, res) {
  const auth = await getAuthenticatedUser(req.body.initData, true);

  if (!auth) {
    res.status(401).json({ error: "INVALID_INIT_DATA" });
    return null;
  }
  if (!auth.subscribed) {
    res.status(403).json({ error: "NOT_SUBSCRIBED" });
    return null;
  }
  if (auth.blocked || !auth.user) {
    res.status(403).json({ error: "USER_BLOCKED" });
    return null;
  }

  return auth.telegramUser.id;
}

function cleanClanName(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function validClanPhoto(value) {
  return (
    typeof value === "string" &&
    value.length <= CLAN_PHOTO_MAX_CHARS &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

/* Klan ligalari */
app.get("/api/clan-leagues", (req, res) => {
  res.json({ leagues: CLAN_LEAGUES });
});

/* Klan rasmi */
app.get("/api/clan/photo/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).end();

    const result = await pool.query(
      "SELECT photo FROM clans WHERE id = $1",
      [id]
    );

    const photo = result.rows[0] && result.rows[0].photo;
    if (!photo) return res.status(404).end();

    const match = photo.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!match) return res.status(404).end();

    res.set("Content-Type", match[1]);
    res.set("Cache-Control", "public, max-age=86400");
    return res.send(Buffer.from(match[2], "base64"));
  } catch (error) {
    console.error("/api/clan/photo:", error);
    return res.status(500).end();
  }
});

/* Top 100 klan */
app.get("/api/clans/top", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        c.id, c.name, c.total_coins, c.updated_at,
        (c.photo IS NOT NULL) AS has_photo,
        (SELECT COUNT(*) FROM users u
          WHERE u.clan_id = c.id AND u.blocked = FALSE) AS members
      FROM clans c
      ORDER BY c.total_coins DESC, c.created_at ASC
      LIMIT 100
    `);

    const clans = result.rows.map((row, index) =>
      formatClan(row, { rank: index + 1 })
    );

    return res.json({ clans });
  } catch (error) {
    console.error("/api/clans/top:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  }
});

/* Mening klanim */
app.post("/api/clan/me", async (req, res) => {
  try {
    const telegramId = await clanAuth(req, res);
    if (!telegramId) return;

    const mine = await pool.query(
      "SELECT clan_id FROM users WHERE telegram_id = $1",
      [telegramId]
    );

    const clanId = mine.rows[0] && mine.rows[0].clan_id;
    if (!clanId) return res.json({ clan: null });

    const result = await pool.query(
      `
      SELECT
        c.id, c.name, c.owner_id, c.total_coins, c.updated_at,
        (c.photo IS NOT NULL) AS has_photo,
        (SELECT COUNT(*) FROM users u
          WHERE u.clan_id = c.id AND u.blocked = FALSE) AS members,
        (SELECT COUNT(*) + 1 FROM clans x
          WHERE x.total_coins > c.total_coins) AS rank
      FROM clans c
      WHERE c.id = $1
      `,
      [clanId]
    );

    if (!result.rows.length) {
      await pool.query(
        "UPDATE users SET clan_id = NULL, clan_earned = 0 WHERE telegram_id = $1",
        [telegramId]
      );
      return res.json({ clan: null });
    }

    const row = result.rows[0];

    const membersResult = await pool.query(
      `
      SELECT telegram_id, first_name, username, photo_url, clan_earned
      FROM users
      WHERE clan_id = $1 AND blocked = FALSE
      ORDER BY clan_earned DESC
      LIMIT 10
      `,
      [clanId]
    );

    const topMembers = membersResult.rows.map((m) => ({
      name: m.first_name || m.username || "Player",
      photoUrl: m.photo_url || null,
      earned: Number(m.clan_earned || 0)
    }));

    return res.json({
      clan: formatClan(row, {
        rank: Number(row.rank),
        isOwner: String(row.owner_id) === String(telegramId),
        inviteLink: `https://t.me/${BOT_USERNAME}?start=clan_${row.id}`,
        topMembers
      })
    });
  } catch (error) {
    console.error("/api/clan/me:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  }
});

/* Klan ichidagi top 100 o'yinchi: kunlik / haftalik / oylik */
app.get("/api/clan/:id/members", async (req, res) => {
  try {
    const clanId = Number(req.params.id);
    if (!Number.isInteger(clanId) || clanId <= 0) {
      return res.status(404).json({ error: "NOT_FOUND" });
    }

    const periods = { day: 1, week: 7, month: 30 };
    const period = periods[req.query.period] ? req.query.period : "day";

    const clanResult = await pool.query(
      `
      SELECT
        c.id, c.name, c.total_coins, c.updated_at,
        (c.photo IS NOT NULL) AS has_photo,
        (SELECT COUNT(*) FROM users u
          WHERE u.clan_id = c.id AND u.blocked = FALSE) AS members,
        (SELECT COUNT(*) + 1 FROM clans x
          WHERE x.total_coins > c.total_coins) AS rank
      FROM clans c
      WHERE c.id = $1
      `,
      [clanId]
    );

    if (!clanResult.rows.length) {
      return res.status(404).json({ error: "NOT_FOUND" });
    }

    const membersResult = await pool.query(
      `
      SELECT
        u.first_name, u.username, u.photo_url,
        COALESCE(SUM(d.earned), 0) AS earned
      FROM users u
      LEFT JOIN clan_member_daily d
        ON d.telegram_id = u.telegram_id
       AND d.clan_id = u.clan_id
       AND d.day > ((NOW() AT TIME ZONE 'Asia/Tashkent')::date - $2::int)
      WHERE u.clan_id = $1 AND u.blocked = FALSE
      GROUP BY u.telegram_id, u.first_name, u.username, u.photo_url, u.clan_earned
      ORDER BY earned DESC, u.clan_earned DESC
      LIMIT 100
      `,
      [clanId, periods[period]]
    );

    const members = membersResult.rows.map((m, index) => ({
      rank: index + 1,
      name: m.first_name || m.username || "Player",
      photoUrl: m.photo_url || null,
      earned: Number(m.earned || 0)
    }));

    return res.json({
      period,
      clan: formatClan(clanResult.rows[0], {
        rank: Number(clanResult.rows[0].rank)
      }),
      members
    });
  } catch (error) {
    console.error("/api/clan/:id/members:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  }
});

/* Klan yaratish */
app.post("/api/clan/create", async (req, res) => {
  const client = await pool.connect();

  try {
    const telegramId = await clanAuth(req, res);
    if (!telegramId) return;

    const name = cleanClanName(req.body.name);

    if (name.length < CLAN_NAME_MIN || name.length > CLAN_NAME_MAX) {
      return res.status(400).json({ error: "INVALID_NAME" });
    }

    let photo = null;
    if (req.body.photo) {
      if (!validClanPhoto(req.body.photo)) {
        return res.status(400).json({ error: "INVALID_PHOTO" });
      }
      photo = req.body.photo;
    }

    await client.query("BEGIN");

    const user = await client.query(
      "SELECT clan_id FROM users WHERE telegram_id = $1 FOR UPDATE",
      [telegramId]
    );

    if (!user.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "USER_NOT_FOUND" });
    }

    if (user.rows[0].clan_id) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "ALREADY_IN_CLAN" });
    }

    const created = await client.query(
      `
      INSERT INTO clans (name, owner_id, photo)
      VALUES ($1, $2, $3)
      RETURNING id
      `,
      [name, telegramId, photo]
    );

    await client.query(
      "UPDATE users SET clan_id = $2, clan_earned = 0 WHERE telegram_id = $1",
      [telegramId, created.rows[0].id]
    );

    await client.query("COMMIT");

    return res.json({ success: true, clanId: created.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});

    if (error && error.code === "23505") {
      return res.status(400).json({ error: "NAME_TAKEN" });
    }

    console.error("/api/clan/create:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  } finally {
    client.release();
  }
});

setInterval(() => {
  pool.query(
    "DELETE FROM clan_member_daily WHERE day < (NOW() AT TIME ZONE 'Asia/Tashkent')::date - 40"
  ).catch((e) => console.error("clan cleanup:", e));
}, 6 * 60 * 60 * 1000);

/* Klanga qo'shilish */
app.post("/api/clan/join", async (req, res) => {
  try {
    const telegramId = await clanAuth(req, res);
    if (!telegramId) return;

    const joined = await joinClanById(telegramId, req.body.clanId);

    if (!joined) {
      return res.status(400).json({ error: "CANNOT_JOIN" });
    }

    return res.json({ success: true });
  } catch (error) {
    console.error("/api/clan/join:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  }
});

/* Klandan chiqish */
app.post("/api/clan/leave", async (req, res) => {
  const client = await pool.connect();

  try {
    const telegramId = await clanAuth(req, res);
    if (!telegramId) return;

    await client.query("BEGIN");

    const user = await client.query(
      "SELECT clan_id FROM users WHERE telegram_id = $1 FOR UPDATE",
      [telegramId]
    );

    const clanId = user.rows[0] && user.rows[0].clan_id;

    if (!clanId) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "NOT_IN_CLAN" });
    }

    await client.query(
      "UPDATE users SET clan_id = NULL, clan_earned = 0 WHERE telegram_id = $1",
      [telegramId]
    );

    const clan = await client.query(
      "SELECT owner_id FROM clans WHERE id = $1 FOR UPDATE",
      [clanId]
    );

    if (clan.rows.length && String(clan.rows[0].owner_id) === String(telegramId)) {
      // Egasi chiqsa: eng ko'p coin yig'gan a'zo yangi ega bo'ladi,
      // a'zo qolmasa klan o'chiriladi.
      const next = await client.query(
        `
        SELECT telegram_id FROM users
        WHERE clan_id = $1 AND blocked = FALSE
        ORDER BY clan_earned DESC
        LIMIT 1
        `,
        [clanId]
      );

      if (next.rows.length) {
        await client.query(
          "UPDATE clans SET owner_id = $2 WHERE id = $1",
          [clanId, next.rows[0].telegram_id]
        );
      } else {
        await client.query("DELETE FROM clans WHERE id = $1", [clanId]);
      }
    }

    await client.query("COMMIT");
    return res.json({ success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("/api/clan/leave:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  } finally {
    client.release();
  }
});

/* Klan rasmini almashtirish (faqat ega) */
app.post("/api/clan/photo", async (req, res) => {
  try {
    const telegramId = await clanAuth(req, res);
    if (!telegramId) return;

    if (!validClanPhoto(req.body.photo)) {
      return res.status(400).json({ error: "INVALID_PHOTO" });
    }

    const result = await pool.query(
      `
      UPDATE clans
      SET photo = $2, updated_at = CURRENT_TIMESTAMP
      WHERE owner_id = $1
      RETURNING id
      `,
      [telegramId, req.body.photo]
    );

    if (!result.rows.length) {
      return res.status(403).json({ error: "NOT_OWNER" });
    }

    return res.json({ success: true });
  } catch (error) {
    console.error("/api/clan/photo:", error);
    return res.status(500).json({ error: "SERVER_ERROR" });
  }
});


/* =====================================================
   STATUS
===================================================== */

app.get(
  "/api/status",
  async (req, res) => {

    try {

      const result =
        await pool.query(
          `
          SELECT
            COUNT(*) AS users,

            COALESCE(
              SUM(balance),
              0
            ) AS total_balance

          FROM users
          `
        );

      return res.json({
        online: true,

        users:
          Number(
            result.rows[0].users
          ),

        totalBalance:
          Number(
            result.rows[0].total_balance
          )
      });

    } catch (error) {

      console.error(
        "/api/status:",
        error
      );

      return res.status(500).json({
        online: false
      });
    }
  }
);


/* =====================================================
   HEALTH
===================================================== */

app.get(
  "/health",
  async (req, res) => {

    // Bazani ham "uyg'oq" ushlab turadi (UptimeRobot har 5 daqiqada chaqiradi).
    let db = "ok";
    try {
      await pool.query("SELECT 1");
    } catch (error) {
      db = "error";
      console.error("Health DB check:", error.message);
    }

    return res.status(200).json({
      status: "ok",
      db,
      service: "UZCOIN",
      uptime: process.uptime()
    });
  }
);


/* =====================================================
   WEBHOOK
===================================================== */

app.post(
  "/telegram-webhook",
  async (req, res) => {

    try {

      await bot.handleUpdate(
        req.body
      );

      return res.sendStatus(200);

    } catch (error) {

      console.error(
        "Webhook error:",
        error
      );

      return res.sendStatus(500);
    }
  }
);


/* =====================================================
   START SERVER
===================================================== */

async function startServer() {

  try {

    await initDatabase();

    try {

      await bot.telegram.setWebhook(
        `${PUBLIC_URL}/telegram-webhook`
      );

      console.log(
        "Telegram webhook:",
        `${PUBLIC_URL}/telegram-webhook`
      );

    } catch (error) {

      console.error(
        "Webhook setup error:",
        error.message
      );
    }

    const PORT =
      process.env.PORT || 3000;

    app.listen(
      PORT,
      () => {

        console.log(
          `UZCOIN server running on port ${PORT}`
        );

      }
    );

  } catch (error) {

    console.error(
      "Server startup error:",
      error
    );

    process.exit(1);
  }
}

startServer();

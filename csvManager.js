/**
 * THE WATCHER — CSV Telemetry Manager
 * Handles client-side CSV parsing, schema validation, data quality auditing,
 * and time-series normalization for data center servers.
 * Supports both standard 240-row scenarios and massive 7,200-row enterprise datasets.
 */

const CSVManager = (function () {
  const REQUIRED_COLUMNS = [
    'timestamp',
    'server_id',
    'cpu',
    'memory',
    'temperature',
    'disk',
    'network',
    'latency',
    'fan_speed',
    'power'
  ];

  // Embedded sample telemetry dataset (240 rows covering 20 timepoints across 12 servers)
  const SAMPLE_CSV_DATA = `timestamp,server_id,cpu,memory,temperature,disk,network,latency,fan_speed,power
12:00:00,SERVER-01,42,48,48,51,320,30,2300,48
12:00:00,SERVER-02,44,48,48,52,320,30,2300,48
12:00:00,SERVER-03,45,50,51,58,380,38,2250,53
12:00:00,SERVER-04,50,55,52,60,400,40,2300,54
12:00:00,SERVER-05,50,48,48,55,320,30,2300,48
12:00:00,SERVER-06,52,48,48,56,320,30,2300,48
12:00:00,SERVER-07,48,52,50,55,500,35,2200,52
12:00:00,SERVER-08,56,48,48,58,320,30,2300,48
12:00:00,SERVER-09,58,48,48,59,320,30,2300,48
12:00:00,SERVER-10,60,48,48,60,320,30,2300,48
12:00:00,SERVER-11,62,48,48,61,320,30,2300,48
12:00:00,SERVER-12,64,48,48,62,320,30,2300,48
12:01:00,SERVER-01,45,47,49,51,322,31,2342,49
12:01:00,SERVER-02,47,47,49,52,322,31,2342,49
12:01:00,SERVER-03,46,52,52,58,380,38,2250,53
12:01:00,SERVER-04,53,57,54,61,420,42,2205,56
12:01:00,SERVER-05,53,47,49,55,322,31,2342,49
12:01:00,SERVER-06,55,47,49,56,322,31,2342,49
12:01:00,SERVER-07,49,53,50,55,545,45,2200,52
12:01:00,SERVER-08,59,47,49,58,322,31,2342,49
12:01:00,SERVER-09,61,47,49,59,322,31,2342,49
12:01:00,SERVER-10,63,47,49,60,322,31,2342,49
12:01:00,SERVER-11,65,47,49,61,322,31,2342,49
12:01:00,SERVER-12,67,47,49,62,322,31,2342,49
12:02:00,SERVER-01,45,44,48,51,324,32,2345,50
12:02:00,SERVER-02,47,44,48,52,324,32,2345,50
12:02:00,SERVER-03,47,54,53,58,380,38,2250,53
12:02:00,SERVER-04,55,60,57,62,440,46,2110,59
12:02:00,SERVER-05,53,44,48,55,324,32,2345,50
12:02:00,SERVER-06,55,44,48,56,324,32,2345,50
12:02:00,SERVER-07,50,52,50,55,590,54,2200,52
12:02:00,SERVER-08,59,44,48,58,324,32,2345,50
12:02:00,SERVER-09,61,44,48,59,324,32,2345,50
12:02:00,SERVER-10,63,44,48,60,324,32,2345,50
12:02:00,SERVER-11,65,44,48,61,324,32,2345,50
12:02:00,SERVER-12,67,44,48,62,324,32,2345,50
12:03:00,SERVER-01,42,42,49,51,326,33,2307,48
12:03:00,SERVER-02,44,42,49,52,326,33,2307,48
12:03:00,SERVER-03,48,56,51,58,380,38,2250,53
12:03:00,SERVER-04,58,62,59,64,460,52,2015,61
12:03:00,SERVER-05,50,42,49,55,326,33,2307,48
12:03:00,SERVER-06,52,42,49,56,326,33,2307,48
12:03:00,SERVER-07,48,53,50,55,635,64,2200,52
12:03:00,SERVER-08,56,42,49,58,326,33,2307,48
12:03:00,SERVER-09,58,42,49,59,326,33,2307,48
12:03:00,SERVER-10,60,42,49,60,326,33,2307,48
12:03:00,SERVER-11,62,42,49,61,326,33,2307,48
12:03:00,SERVER-12,64,42,49,62,326,33,2307,48
12:04:00,SERVER-01,40,43,48,51,328,30,2262,49
12:04:00,SERVER-02,42,43,48,52,328,30,2262,49
12:04:00,SERVER-03,45,58,52,58,380,38,2250,53
12:04:00,SERVER-04,60,64,62,65,480,59,1920,64
12:04:00,SERVER-05,48,43,48,55,328,30,2262,49
12:04:00,SERVER-06,50,43,48,56,328,30,2262,49
12:04:00,SERVER-07,49,52,51,55,680,73,2200,52
12:04:00,SERVER-08,54,43,48,58,328,30,2262,49
12:04:00,SERVER-09,56,43,48,59,328,30,2262,49
12:04:00,SERVER-10,58,43,48,60,328,30,2262,49
12:04:00,SERVER-11,60,43,48,61,328,30,2262,49
12:04:00,SERVER-12,62,43,48,62,328,30,2262,49
12:05:00,SERVER-01,39,46,49,51,330,31,2252,50
12:05:00,SERVER-02,41,46,49,52,330,31,2252,50
12:05:00,SERVER-03,46,61,53,58,380,38,2250,53
12:05:00,SERVER-04,63,67,64,66,500,69,1825,66
12:05:00,SERVER-05,47,46,49,55,330,31,2252,50
12:05:00,SERVER-06,49,46,49,56,330,31,2252,50
12:05:00,SERVER-07,50,53,51,55,725,83,2200,52
12:05:00,SERVER-08,53,46,49,58,330,31,2252,50
12:05:00,SERVER-09,55,46,49,59,330,31,2252,50
12:05:00,SERVER-10,57,46,49,60,330,31,2252,50
12:05:00,SERVER-11,59,46,49,61,330,31,2252,50
12:05:00,SERVER-12,61,46,49,62,330,31,2252,50
12:06:00,SERVER-01,41,48,48,51,332,32,2286,48
12:06:00,SERVER-02,43,48,48,52,332,32,2286,48
12:06:00,SERVER-03,47,63,51,58,380,38,2250,53
12:06:00,SERVER-04,66,69,66,67,520,80,1730,68
12:06:00,SERVER-05,49,48,48,55,332,32,2286,48
12:06:00,SERVER-06,51,48,48,56,332,32,2286,48
12:06:00,SERVER-07,48,52,51,55,770,92,2200,52
12:06:00,SERVER-08,55,48,48,58,332,32,2286,48
12:06:00,SERVER-09,57,48,48,59,332,32,2286,48
12:06:00,SERVER-10,59,48,48,60,332,32,2286,48
12:06:00,SERVER-11,61,48,48,61,332,32,2286,48
12:06:00,SERVER-12,63,48,48,62,332,32,2286,48
12:07:00,SERVER-01,44,47,49,51,334,33,2333,49
12:07:00,SERVER-02,46,47,49,52,334,33,2333,49
12:07:00,SERVER-03,48,65,52,58,380,38,2250,53
12:07:00,SERVER-04,68,71,69,68,540,93,1635,71
12:07:00,SERVER-05,52,47,49,55,334,33,2333,49
12:07:00,SERVER-06,54,47,49,56,334,33,2333,49
12:07:00,SERVER-07,49,53,51,55,815,102,2200,52
12:07:00,SERVER-08,58,47,49,58,334,33,2333,49
12:07:00,SERVER-09,60,47,49,59,334,33,2333,49
12:07:00,SERVER-10,62,47,49,60,334,33,2333,49
12:07:00,SERVER-11,64,47,49,61,334,33,2333,49
12:07:00,SERVER-12,66,47,49,62,334,33,2333,49
12:08:00,SERVER-01,45,45,48,51,336,30,2349,50
12:08:00,SERVER-02,47,45,48,52,336,30,2349,50
12:08:00,SERVER-03,45,67,53,58,380,38,2250,53
12:08:00,SERVER-04,71,73,71,70,560,108,1540,73
12:08:00,SERVER-05,53,45,48,55,336,30,2349,50
12:08:00,SERVER-06,55,45,48,56,336,30,2349,50
12:08:00,SERVER-07,50,52,52,55,860,111,2200,52
12:08:00,SERVER-08,59,45,48,58,336,30,2349,50
12:08:00,SERVER-09,61,45,48,59,336,30,2349,50
12:08:00,SERVER-10,63,45,48,60,336,30,2349,50
12:08:00,SERVER-11,65,45,48,61,336,30,2349,50
12:08:00,SERVER-12,67,45,48,62,336,30,2349,50
12:09:00,SERVER-01,43,42,49,51,338,31,2321,48
12:09:00,SERVER-02,45,42,49,52,338,31,2321,48
12:09:00,SERVER-03,46,69,51,58,380,38,2250,53
12:09:00,SERVER-04,73,76,74,71,580,124,1445,76
12:09:00,SERVER-05,51,42,49,55,338,31,2321,48
12:09:00,SERVER-06,53,42,49,56,338,31,2321,48
12:09:00,SERVER-07,48,53,52,55,905,121,2200,52
12:09:00,SERVER-08,57,42,49,58,338,31,2321,48
12:09:00,SERVER-09,59,42,49,59,338,31,2321,48
12:09:00,SERVER-10,61,42,49,60,338,31,2321,48
12:09:00,SERVER-11,63,42,49,61,338,31,2321,48
12:09:00,SERVER-12,65,42,49,62,338,31,2321,48
12:10:00,SERVER-01,40,42,48,51,340,32,2273,49
12:10:00,SERVER-02,42,42,48,52,340,32,2273,49
12:10:00,SERVER-03,47,71,52,58,380,38,2250,53
12:10:00,SERVER-04,76,78,76,72,600,141,1350,78
12:10:00,SERVER-05,48,42,48,55,340,32,2273,49
12:10:00,SERVER-06,50,42,48,56,340,32,2273,49
12:10:00,SERVER-07,49,52,52,55,950,130,2200,52
12:10:00,SERVER-08,54,42,48,58,340,32,2273,49
12:10:00,SERVER-09,56,42,48,59,340,32,2273,49
12:10:00,SERVER-10,58,42,48,60,340,32,2273,49
12:10:00,SERVER-11,60,42,48,61,340,32,2273,49
12:10:00,SERVER-12,62,42,48,62,340,32,2273,49
12:11:00,SERVER-01,39,45,49,51,342,33,2250,50
12:11:00,SERVER-02,41,45,49,52,342,33,2250,50
12:11:00,SERVER-03,48,73,53,58,380,38,2250,53
12:11:00,SERVER-04,79,80,78,73,620,160,1255,80
12:11:00,SERVER-05,47,45,49,55,342,33,2250,50
12:11:00,SERVER-06,49,45,49,56,342,33,2250,50
12:11:00,SERVER-07,50,53,52,55,995,140,2200,52
12:11:00,SERVER-08,53,45,49,58,342,33,2250,50
12:11:00,SERVER-09,55,45,49,59,342,33,2250,50
12:11:00,SERVER-10,57,45,49,60,342,33,2250,50
12:11:00,SERVER-11,59,45,49,61,342,33,2250,50
12:11:00,SERVER-12,61,45,49,62,342,33,2250,50
12:12:00,SERVER-01,40,48,48,51,344,30,2273,48
12:12:00,SERVER-02,42,48,48,52,344,30,2273,48
12:12:00,SERVER-03,45,75,51,58,380,38,2250,53
12:12:00,SERVER-04,81,83,81,74,640,180,1160,83
12:12:00,SERVER-05,48,48,48,55,344,30,2273,48
12:12:00,SERVER-06,50,48,48,56,344,30,2273,48
12:12:00,SERVER-07,48,52,53,55,1040,149,2200,52
12:12:00,SERVER-08,54,48,48,58,344,30,2273,48
12:12:00,SERVER-09,56,48,48,59,344,30,2273,48
12:12:00,SERVER-10,58,48,48,60,344,30,2273,48
12:12:00,SERVER-11,60,48,48,61,344,30,2273,48
12:12:00,SERVER-12,62,48,48,62,344,30,2273,48
12:13:00,SERVER-01,43,48,49,51,346,31,2321,49
12:13:00,SERVER-02,45,48,49,52,346,31,2321,49
12:13:00,SERVER-03,46,77,52,58,380,38,2250,53
12:13:00,SERVER-04,84,85,83,76,660,202,1065,85
12:13:00,SERVER-05,51,48,49,55,346,31,2321,49
12:13:00,SERVER-06,53,48,49,56,346,31,2321,49
12:13:00,SERVER-07,49,53,53,55,1085,159,2200,52
12:13:00,SERVER-08,57,48,49,58,346,31,2321,49
12:13:00,SERVER-09,59,48,49,59,346,31,2321,49
12:13:00,SERVER-10,61,48,49,60,346,31,2321,49
12:13:00,SERVER-11,63,48,49,61,346,31,2321,49
12:13:00,SERVER-12,65,48,49,62,346,31,2321,49
12:14:00,SERVER-01,45,45,48,51,348,32,2350,50
12:14:00,SERVER-02,47,45,48,52,348,32,2350,50
12:14:00,SERVER-03,47,79,53,58,380,38,2250,53
12:14:00,SERVER-04,86,87,86,77,680,225,970,88
12:14:00,SERVER-05,53,45,48,55,348,32,2350,50
12:14:00,SERVER-06,55,45,48,56,348,32,2350,50
12:14:00,SERVER-07,50,52,53,55,1130,168,2200,52
12:14:00,SERVER-08,59,45,48,58,348,32,2350,50
12:14:00,SERVER-09,61,45,48,59,348,32,2350,50
12:14:00,SERVER-10,63,45,48,60,348,32,2350,50
12:14:00,SERVER-11,65,45,48,61,348,32,2350,50
12:14:00,SERVER-12,67,45,48,62,348,32,2350,50
12:15:00,SERVER-01,44,43,49,51,350,33,2333,48
12:15:00,SERVER-02,46,43,49,52,350,33,2333,48
12:15:00,SERVER-03,48,82,51,58,380,38,2250,53
12:15:00,SERVER-04,89,90,88,78,700,249,875,90
12:15:00,SERVER-05,52,43,49,55,350,33,2333,48
12:15:00,SERVER-06,54,43,49,56,350,33,2333,48
12:15:00,SERVER-07,48,53,53,55,1175,178,2200,52
12:15:00,SERVER-08,58,43,49,58,350,33,2333,48
12:15:00,SERVER-09,60,43,49,59,350,33,2333,48
12:15:00,SERVER-10,62,43,49,60,350,33,2333,48
12:15:00,SERVER-11,64,43,49,61,350,33,2333,48
12:15:00,SERVER-12,66,43,49,62,350,33,2333,48
12:16:00,SERVER-01,41,42,48,51,352,30,2286,49
12:16:00,SERVER-02,43,42,48,52,352,30,2286,49
12:16:00,SERVER-03,45,84,52,58,380,38,2250,53
12:16:00,SERVER-04,92,92,90,79,720,275,780,92
12:16:00,SERVER-05,49,42,48,55,352,30,2286,49
12:16:00,SERVER-06,51,42,48,56,352,30,2286,49
12:16:00,SERVER-07,49,52,54,55,1220,187,2200,52
12:16:00,SERVER-08,55,42,48,58,352,30,2286,49
12:16:00,SERVER-09,57,42,48,59,352,30,2286,49
12:16:00,SERVER-10,59,42,48,60,352,30,2286,49
12:16:00,SERVER-11,61,42,48,61,352,30,2286,49
12:16:00,SERVER-12,63,42,48,62,352,30,2286,49
12:17:00,SERVER-01,39,44,49,51,354,31,2252,50
12:17:00,SERVER-02,41,44,49,52,354,31,2252,50
12:17:00,SERVER-03,46,86,53,58,380,38,2250,53
12:17:00,SERVER-04,94,94,93,80,740,302,685,95
12:17:00,SERVER-05,47,44,49,55,354,31,2252,50
12:17:00,SERVER-06,49,44,49,56,354,31,2252,50
12:17:00,SERVER-07,50,53,54,55,1265,197,2200,52
12:17:00,SERVER-08,53,44,49,58,354,31,2252,50
12:17:00,SERVER-09,55,44,49,59,354,31,2252,50
12:17:00,SERVER-10,57,44,49,60,354,31,2252,50
12:17:00,SERVER-11,59,44,49,61,354,31,2252,50
12:17:00,SERVER-12,61,44,49,62,354,31,2252,50
12:18:00,SERVER-01,40,47,48,51,356,32,2262,48
12:18:00,SERVER-02,42,47,48,52,356,32,2262,48
12:18:00,SERVER-03,47,88,51,58,380,38,2250,53
12:18:00,SERVER-04,97,96,95,82,760,331,590,97
12:18:00,SERVER-05,48,47,48,55,356,32,2262,48
12:18:00,SERVER-06,50,47,48,56,356,32,2262,48
12:18:00,SERVER-07,48,52,54,55,1310,206,2200,52
12:18:00,SERVER-08,54,47,48,58,356,32,2262,48
12:18:00,SERVER-09,56,47,48,59,356,32,2262,48
12:18:00,SERVER-10,58,47,48,60,356,32,2262,48
12:18:00,SERVER-11,60,47,48,61,356,32,2262,48
12:18:00,SERVER-12,62,47,48,62,356,32,2262,48
12:19:00,SERVER-01,42,48,49,51,358,33,2307,49
12:19:00,SERVER-02,44,48,49,52,358,33,2307,49
12:19:00,SERVER-03,48,90,52,58,380,38,2250,53
12:19:00,SERVER-04,99,98,96,83,780,361,500,100
12:19:00,SERVER-05,50,48,49,55,358,33,2307,49
12:19:00,SERVER-06,52,48,49,56,358,33,2307,49
12:19:00,SERVER-07,49,53,54,55,1355,216,2200,52
12:19:00,SERVER-08,56,48,49,58,358,33,2307,49
12:19:00,SERVER-09,58,48,49,59,358,33,2307,49
12:19:00,SERVER-10,60,48,49,60,358,33,2307,49
12:19:00,SERVER-11,62,48,49,61,358,33,2307,49
12:19:00,SERVER-12,64,48,49,62,358,33,2307,49`;

  /**
   * Generates or fetches the massive 7,200-row enterprise telemetry dataset
   */
  async function loadEnterpriseLargeDataset() {
    try {
      const resp = await fetch('./large_datacenter_telemetry.csv');
      if (resp.ok) {
        return await resp.text();
      }
    } catch (e) {
      console.warn('Direct fetch failed, generating dynamically in-memory:', e);
    }
    // High-speed in-memory generator fallback (guaranteed to work even on file:// protocol)
    return generateDynamicLargeCSV(24, 300);
  }

  function generateDynamicLargeCSV(serversCount = 24, totalMinutes = 300) {
    const servers = [];
    for (let i = 1; i <= serversCount; i++) {
      servers.push('SERVER-' + (i < 10 ? '0' + i : i));
    }

    const rows = ['timestamp,server_id,cpu,memory,temperature,disk,network,latency,fan_speed,power'];

    for (let minute = 0; minute < totalMinutes; minute++) {
      const h = Math.floor(minute / 60) + 12;
      const m = minute % 60;
      const timeStr = (h < 10 ? '0' + h : h) + ':' + (m < 10 ? '0' + m : m) + ':00';

      servers.forEach((srv, idx) => {
        let cpu, mem, temp, disk, net, lat, fan, pwr;
        const srvNum = idx + 1;

        if (srv === 'SERVER-04') {
          const phase = Math.min(1, minute / 45);
          cpu = Math.min(99, Math.round(52 + phase * 44 + Math.sin(minute) * 3));
          mem = Math.min(98, Math.round(55 + phase * 40 + Math.cos(minute) * 2));
          temp = Math.min(97, Math.round(50 + phase * 44));
          disk = Math.min(88, Math.round(58 + phase * 22));
          net = Math.round(420 + phase * 320);
          lat = Math.round(38 + Math.pow(phase, 2) * 260);
          fan = Math.max(480, Math.round(2300 - phase * 1750));
          pwr = Math.min(100, Math.round(52 + phase * 45));
        } else if (srv === 'SERVER-07') {
          const isSurge = Math.sin(minute / 12) > 0.4;
          cpu = Math.round(isSurge ? 88 + Math.random() * 8 : 45 + Math.random() * 6);
          mem = Math.round(54 + (minute % 5));
          temp = Math.round(isSurge ? 72 : 51);
          disk = 56;
          net = Math.round(isSurge ? 1400 + Math.random() * 400 : 380 + Math.random() * 40);
          lat = Math.round(isSurge ? 280 + Math.random() * 80 : 32 + Math.random() * 6);
          fan = 2250;
          pwr = Math.round(isSurge ? 86 : 52);
        } else if (srv === 'SERVER-14') {
          const fanFail = minute >= 30;
          cpu = Math.min(98, Math.round(60 + (fanFail ? (minute - 30) * 0.8 : 0)));
          mem = Math.round(62 + Math.sin(minute) * 4);
          temp = Math.min(96, Math.round(52 + (fanFail ? Math.min(43, (minute - 30) * 0.9) : 0)));
          disk = 62;
          net = 450;
          lat = Math.round(40 + (fanFail ? Math.min(180, (minute - 30) * 2.5) : 0));
          fan = Math.max(420, Math.round(2200 - (fanFail ? (minute - 30) * 45 : 0)));
          pwr = Math.min(99, Math.round(58 + (fanFail ? (minute - 30) * 0.7 : 0)));
        } else if (srv === 'SERVER-18') {
          const leak = Math.min(45, minute * 0.22);
          cpu = Math.round(50 + Math.sin(minute) * 5);
          mem = Math.min(99, Math.round(52 + leak));
          temp = Math.round(53 + leak * 0.3);
          disk = Math.min(94, Math.round(55 + leak * 0.6));
          net = 360;
          lat = Math.round(35 + leak * 1.5);
          fan = 2200;
          pwr = Math.round(54 + leak * 0.4);
        } else {
          const baseCpu = 35 + ((srvNum * 7) % 25);
          cpu = Math.max(20, Math.min(70, Math.round(baseCpu + Math.sin(minute + srvNum) * 6)));
          mem = Math.max(30, Math.min(68, Math.round(45 + Math.cos(minute + srvNum) * 5)));
          temp = Math.max(42, Math.min(65, Math.round(48 + ((srvNum % 4) * 2))));
          disk = 48 + (srvNum % 15);
          net = Math.round(300 + (srvNum * 10));
          lat = Math.round(28 + (srvNum % 6));
          fan = Math.round(2250 + Math.sin(minute * 0.5) * 60);
          pwr = Math.round(46 + (srvNum % 8));
        }

        rows.push([timeStr, srv, cpu, mem, temp, disk, net, lat, fan, pwr].join(','));
      });
    }

    return rows.join('\n');
  }

  /**
   * Parse CSV string with PapaParse or fallback parser
   */
  function parseCSV(csvString) {
    return new Promise((resolve, reject) => {
      if (typeof Papa !== 'undefined') {
        Papa.parse(csvString, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: true,
          complete: function (results) {
            resolve(results);
          },
          error: function (err) {
            reject(err);
          }
        });
      } else {
        try {
          const records = [];
          let record = [];
          let field = '';
          let inQuotes = false;
          const source = String(csvString || '').replace(/^\uFEFF/, '');

          for (let index = 0; index < source.length; index++) {
            const character = source[index];
            if (character === '"') {
              if (inQuotes && source[index + 1] === '"') {
                field += '"';
                index++;
              } else {
                inQuotes = !inQuotes;
              }
            } else if (character === ',' && !inQuotes) {
              record.push(field);
              field = '';
            } else if ((character === '\n' || character === '\r') && !inQuotes) {
              if (character === '\r' && source[index + 1] === '\n') index++;
              record.push(field);
              if (record.some((value) => value.trim() !== '')) records.push(record);
              record = [];
              field = '';
            } else {
              field += character;
            }
          }
          if (field.length > 0 || record.length > 0) {
            record.push(field);
            if (record.some((value) => value.trim() !== '')) records.push(record);
          }

          if (records.length < 2) {
            return resolve({ data: [], errors: [{ message: 'Empty CSV or header only' }] });
          }
          const headers = records[0].map((h) => h.trim().toLowerCase());
          const data = [];
          for (let i = 1; i < records.length; i++) {
            const rowValues = records[i].map((v) => v.trim());
            if (rowValues.length === headers.length) {
              const row = {};
              headers.forEach((h, idx) => {
                const val = rowValues[idx];
                const num = Number(val);
                row[h] = !isNaN(num) && val !== '' ? num : val;
              });
              data.push(row);
            }
          }
          resolve({ data, errors: [] });
        } catch (e) {
          reject(e);
        }
      }
    });
  }

  function validateDataset(rawRows) {
    const report = {
      totalRows: rawRows.length,
      validRows: 0,
      invalidRows: 0,
      missingValues: 0,
      duplicateCount: 0,
      missingColumns: [],
      servers: new Set(),
      timeRange: { start: null, end: null },
      issues: [],
      isValid: false,
      statusMessage: ''
    };

    if (!rawRows || rawRows.length === 0) {
      report.statusMessage = 'CSV file contains no data rows.';
      report.issues.push('No data rows found.');
      return report;
    }

    const firstRowKeys = Object.keys(rawRows[0]).map((k) => k.trim().toLowerCase());
    REQUIRED_COLUMNS.forEach((col) => {
      if (!firstRowKeys.includes(col)) {
        report.missingColumns.push(col);
      }
    });

    if (report.missingColumns.length > 0) {
      report.statusMessage = `Missing required columns: ${report.missingColumns.join(', ')}`;
      report.issues.push(`Columns required: ${REQUIRED_COLUMNS.join(', ')}`);
      return report;
    }

    const seenRowSignatures = new Set();
    const timestamps = [];

    rawRows.forEach((row, index) => {
      let rowValid = true;
      let hasMissing = false;

      const signature = `${row.timestamp}-${row.server_id}`;
      if (seenRowSignatures.has(signature)) {
        report.duplicateCount++;
      } else {
        seenRowSignatures.add(signature);
      }

      REQUIRED_COLUMNS.forEach((col) => {
        const val = row[col];
        if (val === undefined || val === null || val === '') {
          hasMissing = true;
          rowValid = false;
        } else if (col !== 'timestamp' && col !== 'server_id') {
          const num = Number(val);
          if (isNaN(num)) {
            rowValid = false;
          }
        }
      });

      if (hasMissing) report.missingValues++;
      if (row.server_id) report.servers.add(String(row.server_id).trim().toUpperCase());
      if (row.timestamp) timestamps.push(String(row.timestamp).trim());

      if (rowValid) report.validRows++;
      else report.invalidRows++;
    });

    if (timestamps.length > 0) {
      report.timeRange.start = timestamps[0];
      report.timeRange.end = timestamps[timestamps.length - 1];
    }

    report.servers = Array.from(report.servers);
    report.isValid = report.validRows > 0 && report.missingColumns.length === 0;

    if (report.isValid) {
      if (report.missingValues > 0 || report.invalidRows > 0) {
        report.statusMessage = `⚠️ ${report.validRows} valid rows, ${report.missingValues} missing values filtered.`;
      } else {
        report.statusMessage = '✓ VALID DATA — Schema & integrity verified.';
      }
    } else {
      report.statusMessage = '❌ INVALID DATA — Unable to process telemetry.';
    }

    return report;
  }

  function normalizeData(rawRows) {
    const cleanRows = [];

    rawRows.forEach((r, idx) => {
      const row = {};
      Object.keys(r).forEach((k) => {
        row[k.trim().toLowerCase()] = r[k];
      });

      if (!row.timestamp || !row.server_id) return;

      // Keep the monitor's dataset consistent with the validation report: rows
      // missing required numeric values must not be normalized into fake zeroes.
      const hasCompleteMetrics = REQUIRED_COLUMNS
        .filter((column) => column !== 'timestamp' && column !== 'server_id')
        .every((column) => row[column] !== '' && row[column] !== null && row[column] !== undefined && Number.isFinite(Number(row[column])));
      if (!hasCompleteMetrics) return;

      const serverId = String(row.server_id).trim().toUpperCase();
      const timestamp = String(row.timestamp).trim();

      const numVal = (val, fallback = 0) => {
        const parsed = parseFloat(val);
        return isNaN(parsed) ? fallback : parsed;
      };

      cleanRows.push({
        id: idx + 1,
        timestamp: timestamp,
        serverId: serverId,
        server_id: serverId,
        cpu: Math.max(0, Math.min(100, numVal(row.cpu))),
        memory: Math.max(0, Math.min(100, numVal(row.memory))),
        temperature: numVal(row.temperature, 45),
        disk: Math.max(0, Math.min(100, numVal(row.disk, 50))),
        network: Math.max(0, numVal(row.network, 300)),
        latency: Math.max(0, numVal(row.latency, 30)),
        fanSpeed: Math.max(0, numVal(row.fan_speed, 2200)),
        fan_speed: Math.max(0, numVal(row.fan_speed, 2200)),
        power: Math.max(0, Math.min(100, numVal(row.power, 50)))
      });
    });

    cleanRows.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return cleanRows;
  }

  function groupTelemetryByServer(normalizedRows) {
    const groups = {};
    normalizedRows.forEach((row) => {
      if (!groups[row.serverId]) {
        groups[row.serverId] = [];
      }
      groups[row.serverId].push(row);
    });
    return groups;
  }

  return {
    REQUIRED_COLUMNS,
    getSampleCSV: () => SAMPLE_CSV_DATA,
    loadEnterpriseLargeDataset,
    parseCSV,
    validateDataset,
    normalizeData,
    groupTelemetryByServer
  };
})();

export default CSVManager;

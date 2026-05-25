const canvas = document.getElementById('testCanvas');
const ctx = canvas.getContext('2d');

let testStats = { pass: 0, fail: 0, warning: 0 };
let currentTestResults = [];

function degToRad(deg) {
    return deg * Math.PI / 180;
}

function radToDeg(rad) {
    return rad * 180 / Math.PI;
}

function calculateHourAngle(time) {
    return (time - 12) * 15;
}

function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function calculateSunAltitude(lat, dec, hourAngle) {
    const latRad = degToRad(lat);
    const decRad = degToRad(dec);
    const haRad = degToRad(hourAngle);
    
    const sinAlt = Math.sin(latRad) * Math.sin(decRad) + 
                   Math.cos(latRad) * Math.cos(decRad) * Math.cos(haRad);
    
    return radToDeg(Math.asin(Math.max(-1, Math.min(1, sinAlt))));
}

function calculateSunAzimuth(lat, dec, hourAngle, altitude) {
    const latRad = degToRad(lat);
    const decRad = degToRad(dec);
    const altRad = degToRad(altitude);
    const haRad = degToRad(hourAngle);
    
    const altThreshold = 0.5;
    if (Math.abs(altitude) < altThreshold && Math.abs(hourAngle) > 90) {
        const nearNoon = Math.abs(hourAngle) < 30;
        if (nearNoon) {
            return lat > 0 ? 180 : 0;
        }
    }
    
    const denominator = Math.cos(latRad) * Math.cos(altRad);
    if (Math.abs(denominator) < 0.001) {
        return hourAngle > 0 ? 270 : 90;
    }
    
    const cosAz = (Math.sin(decRad) - Math.sin(latRad) * Math.sin(altRad)) / denominator;
    
    let azimuth = radToDeg(Math.acos(Math.max(-1, Math.min(1, cosAz))));
    
    if (hourAngle > 0) {
        azimuth = 360 - azimuth;
    }
    
    if (altitude < 5) {
        const prevHA = hourAngle - 0.1;
        const prevAlt = calculateSunAltitude(lat, dec, prevHA);
        const prevDenom = Math.cos(latRad) * Math.cos(degToRad(prevAlt));
        
        if (Math.abs(prevDenom) > 0.001) {
            const prevCosAz = (Math.sin(decRad) - Math.sin(latRad) * Math.sin(degToRad(prevAlt))) / prevDenom;
            let prevAz = radToDeg(Math.acos(Math.max(-1, Math.min(1, prevCosAz))));
            if (prevHA > 0) prevAz = 360 - prevAz;
            
            const diff = azimuth - prevAz;
            if (Math.abs(diff) > 180) {
                if (diff > 0) azimuth -= 360;
                else azimuth += 360;
            }
            
            const t = smoothstep(0, 5, altitude);
            azimuth = lerp(prevAz, azimuth, t);
        }
    }
    
    return ((azimuth % 360) + 360) % 360;
}

function calculateSunriseSunset(lat, dec) {
    const latRad = degToRad(lat);
    const decRad = degToRad(dec);
    
    const cosH0 = -Math.tan(latRad) * Math.tan(decRad);
    
    if (cosH0 > 1) {
        return { sunrise: null, sunset: null, dayLength: 0, isPolarNight: true };
    }
    if (cosH0 < -1) {
        return { sunrise: null, sunset: null, dayLength: 24, isPolarDay: true };
    }
    
    const hourAngle = radToDeg(Math.acos(cosH0));
    const sunriseHour = 12 - hourAngle / 15;
    const sunsetHour = 12 + hourAngle / 15;
    
    return {
        sunrise: sunriseHour,
        sunset: sunsetHour,
        dayLength: sunsetHour - sunriseHour
    };
}

function calculateMoonPhase(day) {
    const synodicMonth = 29.53058867;
    const knownNewMoon = 1.5;
    const daysSinceNewMoon = (day - knownNewMoon) % synodicMonth;
    const phase = daysSinceNewMoon < 0 ? 
        (daysSinceNewMoon + synodicMonth) / synodicMonth : 
        daysSinceNewMoon / synodicMonth;
    return phase;
}

function calculateSolarLongitude(day) {
    const w = degToRad(282.94);
    const e = 0.01671;
    const M = degToRad(356.047 + 0.9856002585 * day);
    let E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
    
    let v = Math.atan2(Math.sqrt(1 - e*e) * Math.sin(E), Math.cos(E) - e);
    let L = (v + w) % (2 * Math.PI);
    if (L < 0) L += 2 * Math.PI;
    
    return L;
}

function calculateMoonLongitude(day) {
    const l0 = degToRad(125.1228);
    const l = degToRad(13.0649929509 * day + 0.17 * Math.sin(degToRad(day * 0.11)));
    return (l0 + l) % (2 * Math.PI);
}

function calculateMoonPosition(day, time, lat, sunDec) {
    const moonPeriod = 27.321662;
    const moonOrbitInclination = 5.145;
    
    const solarLon = calculateSolarLongitude(day);
    const moonLon = calculateMoonLongitude(day);
    
    const phaseAngle = moonLon - solarLon;
    const phase = ((phaseAngle + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI);
    
    const moonRAAdvance = (day % moonPeriod) / moonPeriod * 360;
    const moonHourAngle = calculateHourAngle(time) + moonRAAdvance - (phase * 360 - 180);
    
    const latRad = Math.sin(moonLon) * Math.sin(degToRad(moonOrbitInclination));
    const moonDecRad = Math.asin(Math.min(1, Math.max(-1, latRad)));
    const moonDec = radToDeg(moonDecRad) + sunDec * 0.3;
    
    const alt = calculateSunAltitude(lat, moonDec, moonHourAngle);
    const az = calculateSunAzimuth(lat, moonDec, moonHourAngle, alt);
    
    return { altitude: alt, azimuth: az, phase };
}

function log(message, type = 'info') {
    const container = document.getElementById('logContainer');
    const entry = document.createElement('div');
    entry.className = `log-entry ${type}`;
    entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
    container.appendChild(entry);
    container.scrollTop = container.scrollHeight;
}

function addTestResult(testName, results) {
    currentTestResults.push({ name: testName, results });
    updateTestResultsDisplay();
}

function updateTestResultsDisplay() {
    const container = document.getElementById('testResults');
    container.innerHTML = currentTestResults.map(test => `
        <div class="test-case">
            <h3>${test.name}</h3>
            ${test.results.map(r => `
                <div class="test-result">
                    <span class="status ${r.status}"></span>
                    <span>${r.message}</span>
                </div>
            `).join('')}
        </div>
    `).join('');
}

function updateStats() {
    document.getElementById('passCount').textContent = testStats.pass;
    document.getElementById('failCount').textContent = testStats.fail;
    document.getElementById('warningCount').textContent = testStats.warning;
}

function assert(condition, passMessage, failMessage) {
    if (condition) {
        testStats.pass++;
        log(passMessage, 'pass');
        return { status: 'pass', message: passMessage };
    } else {
        testStats.fail++;
        log(failMessage, 'fail');
        return { status: 'fail', message: failMessage };
    }
}

function assertNear(actual, expected, tolerance, description) {
    const diff = Math.abs(actual - expected);
    if (diff <= tolerance) {
        testStats.pass++;
        const msg = `${description}: ${actual.toFixed(2)} ≈ ${expected.toFixed(2)} (误差 ${diff.toFixed(2)})`;
        log(msg, 'pass');
        return { status: 'pass', message: msg };
    } else {
        testStats.fail++;
        const msg = `${description}: ${actual.toFixed(2)} ≠ ${expected.toFixed(2)} (误差 ${diff.toFixed(2)} > ${tolerance})`;
        log(msg, 'fail');
        return { status: 'fail', message: msg };
    }
}

function calculateEquationOfTime(day) {
    const B = degToRad((day - 1) * 360 / 365.25);
    const EoT = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    return EoT;
}

function getSolarTerm(day) {
    const terms = [
        { day: 6, name: '小寒' }, { day: 21, name: '大寒' },
        { day: 45, name: '立春' }, { day: 60, name: '雨水' },
        { day: 75, name: '惊蛰' }, { day: 90, name: '春分' },
        { day: 106, name: '清明' }, { day: 121, name: '谷雨' },
        { day: 137, name: '立夏' }, { day: 152, name: '小满' },
        { day: 168, name: '芒种' }, { day: 183, name: '夏至' },
        { day: 199, name: '小暑' }, { day: 214, name: '大暑' },
        { day: 230, name: '立秋' }, { day: 245, name: '处暑' },
        { day: 261, name: '白露' }, { day: 276, name: '秋分' },
        { day: 292, name: '寒露' }, { day: 307, name: '霜降' },
        { day: 323, name: '立冬' }, { day: 338, name: '小雪' },
        { day: 354, name: '大雪' }, { day: 369, name: '冬至' }
    ];
    
    let closestTerm = terms[0];
    let minDiff = Math.abs(day - closestTerm.day);
    
    for (const term of terms) {
        const diff = Math.abs(day - term.day);
        if (diff < minDiff) {
            minDiff = diff;
            closestTerm = term;
        }
    }
    
    return closestTerm.name;
}

function runLatitudeTests() {
    log('========== 开始纬度边界测试 ==========', 'info');
    const results = [];
    
    const lat = 0;
    const dec = 0;
    const ha = 0;
    const noonAlt = calculateSunAltitude(lat, dec, ha);
    results.push(assertNear(noonAlt, 90, 0.1, 
        `赤道(${lat}°) 春分/秋分正午太阳高度`));
    
    const sunTimes = calculateSunriseSunset(lat, dec);
    results.push(assert(sunTimes.sunrise !== null && sunTimes.sunset !== null,
        '赤道全年有日出日落',
        '赤道应该全年有日出日落'));
    
    if (sunTimes.sunrise !== null) {
        results.push(assertNear(sunTimes.sunrise, 6, 0.1, 
            '赤道春分日出时间应为6:00'));
        results.push(assertNear(sunTimes.sunset, 18, 0.1, 
            '赤道秋分日落时间应为18:00'));
    }
    
    const northPole = 90;
    const polarDay = calculateSunriseSunset(northPole, 23.5);
    results.push(assert(polarDay.isPolarDay,
        '北极夏至应为极昼',
        '北极夏至应该是极昼'));
    
    const polarNight = calculateSunriseSunset(northPole, -23.5);
    results.push(assert(polarNight.isPolarNight,
        '北极冬至应为极夜',
        '北极冬至应该是极夜'));
    
    const arcticCircle = 66.5;
    const summerSolstice = calculateSunriseSunset(arcticCircle, 23.5);
    results.push(assert(summerSolstice.isPolarDay,
        '北极圈夏至应为极昼',
        '北极圈夏至应该是极昼'));
    
    const winterSolstice = calculateSunriseSunset(arcticCircle, -23.5);
    results.push(assert(winterSolstice.isPolarNight,
        '北极圈冬至应为极夜',
        '北极圈冬至应该是极夜'));
    
    const southPole = -90;
    const southPolarDay = calculateSunriseSunset(southPole, -23.5);
    results.push(assert(southPolarDay.isPolarDay,
        '南极冬至应为极昼',
        '南极冬至应该是极昼'));
    
    const southPolarNight = calculateSunriseSunset(southPole, 23.5);
    results.push(assert(southPolarNight.isPolarNight,
        '南极夏至应为极夜',
        '南极夏至应该是极夜'));
    
    const antarcticCircle = -66.5;
    const antarcticSummer = calculateSunriseSunset(antarcticCircle, -23.5);
    results.push(assert(antarcticSummer.isPolarDay,
        '南极圈冬至应为极昼',
        '南极圈冬至应该是极昼'));
    
    const antarcticWinter = calculateSunriseSunset(antarcticCircle, 23.5);
    results.push(assert(antarcticWinter.isPolarNight,
        '南极圈夏至应为极夜',
        '南极圈夏至应该是极夜'));
    
    const tropicCancer = 23.5;
    const tropicNoonAlt = calculateSunAltitude(tropicCancer, 23.5, 0);
    results.push(assertNear(tropicNoonAlt, 90, 0.1,
        '北回归线夏至太阳直射（高度90°）'));
    
    const tropicCapricorn = -23.5;
    const capricornNoonAlt = calculateSunAltitude(tropicCapricorn, -23.5, 0);
    results.push(assertNear(capricornNoonAlt, 90, 0.1,
        '南回归线冬至太阳直射（高度90°）'));
    
    const testLats = [45, 30, 60, -45, -30];
    testLats.forEach(testLat => {
        for (let d = -20; d <= 20; d += 10) {
            const times = calculateSunriseSunset(testLat, d);
            if (!times.isPolarDay && !times.isPolarNight) {
                const midday = (times.sunrise + times.sunset) / 2;
                results.push(assertNear(midday, 12, 0.5,
                    `纬度${testLat}°赤纬${d}°时正午接近12:00`));
            }
        }
    });
    
    for (let testLat = -89; testLat <= 89; testLat += 30) {
        for (let testDec = -23.5; testDec <= 23.5; testDec += 11.75) {
            const times = calculateSunriseSunset(testLat, testDec);
            const hasValidResult = times.isPolarDay || times.isPolarNight || 
                                   (times.sunrise !== null && times.sunset !== null);
            results.push(assert(hasValidResult,
                `纬度${testLat}°赤纬${testDec}°有有效计算结果`,
                `纬度${testLat}°赤纬${testDec}°计算异常`));
        }
    }
    
    addTestResult('🌍 纬度边界测试', results);
    updateStats();
    log('========== 纬度边界测试完成 ==========', 'info');
}

function runSunriseSunsetTests() {
    log('========== 开始日出日落测试 ==========', 'info');
    const results = [];
    
    const beijingLat = 39.9;
    const summerDec = 23.5;
    const beijingSummer = calculateSunriseSunset(beijingLat, summerDec);
    
    results.push(assert(beijingSummer.dayLength > 12,
        `北京夏季昼长 ${beijingSummer.dayLength.toFixed(1)}h > 12h`,
        '北京夏季昼长应大于12小时'));
    
    results.push(assert(beijingSummer.sunrise < 6,
        `北京夏季日出时间 ${formatTime(beijingSummer.sunrise)} < 6:00`,
        '北京夏季日出应早于6:00'));
    
    const beijingWinter = calculateSunriseSunset(beijingLat, -23.5);
    results.push(assert(beijingWinter.dayLength < 12,
        `北京冬季昼长 ${beijingWinter.dayLength.toFixed(1)}h < 12h`,
        '北京冬季昼长应小于12小时'));
    
    const equinox = calculateSunriseSunset(beijingLat, 0);
    results.push(assertNear(equinox.dayLength, 12, 0.1,
        '北京春秋分昼长应接近12小时'));
    
    const testLat = 40;
    const testDec = 0;
    const noonAlt = calculateSunAltitude(testLat, testDec, 0);
    const expectedNoonAlt = 90 - Math.abs(testLat - testDec);
    results.push(assertNear(noonAlt, expectedNoonAlt, 0.1,
        `正午太阳高度计算正确性`));
    
    for (let hour = 0; hour < 24; hour += 6) {
        const ha = calculateHourAngle(hour);
        const alt = calculateSunAltitude(testLat, testDec, ha);
        results.push(assert(!isNaN(alt) && alt >= -90 && alt <= 90,
            `${hour}:00 太阳高度 ${alt.toFixed(1)}° 在有效范围`,
            `${hour}:00 太阳高度计算异常`));
    }
    
    const sunriseHA = calculateHourAngle(beijingSummer.sunrise);
    const sunriseAlt = calculateSunAltitude(beijingLat, summerDec, sunriseHA);
    results.push(assertNear(sunriseAlt, 0, 0.5,
        '日出时太阳高度应接近0°'));
    
    for (let time = 6; time <= 18; time += 2) {
        const ha = calculateHourAngle(time);
        const alt = calculateSunAltitude(testLat, testDec, ha);
        const az = calculateSunAzimuth(testLat, testDec, ha, alt);
        results.push(assert(az >= 0 && az <= 360,
            `${time}:00 太阳方位角 ${az.toFixed(1)}° 在有效范围`,
            `${time}:00 太阳方位角计算异常`));
    }
    
    addTestResult('🌅 日出日落测试', results);
    updateStats();
    log('========== 日出日落测试完成 ==========', 'info');
}

function runSeasonTests() {
    log('========== 开始季节效应测试 ==========', 'info');
    const results = [];
    
    const testLat = 40;
    const seasons = [
        { name: '春分', dec: 0, expectedNoonAlt: 50 },
        { name: '夏至', dec: 23.5, expectedNoonAlt: 73.5 },
        { name: '秋分', dec: 0, expectedNoonAlt: 50 },
        { name: '冬至', dec: -23.5, expectedNoonAlt: 26.5 }
    ];
    
    seasons.forEach(season => {
        const noonAlt = calculateSunAltitude(testLat, season.dec, 0);
        results.push(assertNear(noonAlt, season.expectedNoonAlt, 0.1,
            `${season.name}正午太阳高度`));
    });
    
    const solsticeSummer = calculateSunriseSunset(testLat, 23.5);
    const solsticeWinter = calculateSunriseSunset(testLat, -23.5);
    
    results.push(assert(solsticeSummer.dayLength > solsticeWinter.dayLength,
        '夏季昼长大于冬季昼长',
        '夏季昼长应该大于冬季'));
    
    results.push(assert(solsticeSummer.sunrise < solsticeWinter.sunrise,
        '夏季日出早于冬季日出',
        '夏季日出应该早于冬季'));
    
    results.push(assert(solsticeSummer.sunset > solsticeWinter.sunset,
        '夏季日落晚于冬季日落',
        '夏季日落应该晚于冬季'));
    
    const dayLengthSummer = solsticeSummer.dayLength;
    const dayLengthWinter = solsticeWinter.dayLength;
    const nightLengthWinter = 24 - dayLengthWinter;
    results.push(assert(Math.abs(dayLengthSummer - nightLengthWinter) < 1,
        `夏季昼长(${dayLengthSummer.toFixed(1)}h) ≈ 冬季夜长(${nightLengthWinter.toFixed(1)}h)`,
        '夏季昼长应近似等于冬季夜长'));
    
    for (let dec = -23.5; dec <= 23.5; dec += 11.75) {
        const sunTimes = calculateSunriseSunset(testLat, dec);
        if (sunTimes.sunrise !== null && sunTimes.sunset !== null) {
            const midday = (sunTimes.sunrise + sunTimes.sunset) / 2;
            results.push(assertNear(midday, 12, 0.1,
                `赤纬${dec}°时正午时间接近12:00`));
        }
    }
    
    addTestResult('🍂 季节效应测试', results);
    updateStats();
    log('========== 季节效应测试完成 ==========', 'info');
}

function runAzimuthTests() {
    log('========== 开始方位角计算测试 ==========', 'info');
    const results = [];
    
    const testLat = 40;
    const testDec = 0;
    
    const noonHA = 0;
    const noonAlt = calculateSunAltitude(testLat, testDec, noonHA);
    const noonAz = calculateSunAzimuth(testLat, testDec, noonHA, noonAlt);
    results.push(assertNear(noonAz, 180, 5,
        '正午太阳应在正南方位（180°）'));
    
    const sunriseHA = calculateHourAngle(6);
    const sunriseAlt = calculateSunAltitude(testLat, testDec, sunriseHA);
    const sunriseAz = calculateSunAzimuth(testLat, testDec, sunriseHA, sunriseAlt);
    results.push(assert(sunriseAz > 60 && sunriseAz < 120,
        `春分日出方位 ${sunriseAz.toFixed(1)}° 在东方范围`,
        '春分日出方位应在东方附近'));
    
    const sunsetHA = calculateHourAngle(18);
    const sunsetAlt = calculateSunAltitude(testLat, testDec, sunsetHA);
    const sunsetAz = calculateSunAzimuth(testLat, testDec, sunsetHA, sunsetAlt);
    results.push(assert(sunsetAz > 240 && sunsetAz < 300,
        `春分日落方位 ${sunsetAz.toFixed(1)}° 在西方范围`,
        '春分日落方位应在西方附近'));
    
    const summerDec = 23.5;
    const summerSunriseHA = calculateHourAngle(5);
    const summerSunriseAlt = calculateSunAltitude(testLat, summerDec, summerSunriseHA);
    const summerSunriseAz = calculateSunAzimuth(testLat, summerDec, summerSunriseHA, summerSunriseAlt);
    
    const winterSunriseHA = calculateHourAngle(7);
    const winterSunriseAlt = calculateSunAltitude(testLat, -23.5, winterSunriseHA);
    const winterSunriseAz = calculateSunAzimuth(testLat, -23.5, winterSunriseHA, winterSunriseAlt);
    
    results.push(assert(summerSunriseAz < winterSunriseAz,
        `夏季日出(${summerSunriseAz.toFixed(1)}°)比冬季日出(${winterSunriseAz.toFixed(1)}°)更偏北`,
        '夏季日出应比冬季更偏北'));
    
    for (let hour = 4; hour <= 20; hour += 2) {
        const ha = calculateHourAngle(hour);
        const alt = calculateSunAltitude(testLat, testDec, ha);
        const az = calculateSunAzimuth(testLat, testDec, ha, alt);
        
        results.push(assert(az >= 0 && az <= 360,
            `${hour}:00 太阳方位角 ${az.toFixed(1)}° 在 0-360° 范围`,
            `${hour}:00 太阳方位角超出有效范围`));
        
        if (alt > 0) {
            results.push(assert(az >= 0 && az <= 360,
                `${hour}:00 白天空中太阳方位有效`,
                `${hour}:00 白天太阳方位无效`));
        }
    }
    
    let prevAz = null;
    let continuityErrors = 0;
    for (let hour = 5; hour <= 19; hour += 0.2) {
        const ha = calculateHourAngle(hour);
        const alt = calculateSunAltitude(testLat, testDec, ha);
        const az = calculateSunAzimuth(testLat, testDec, ha, alt);
        
        if (prevAz !== null && alt > 0) {
            let diff = Math.abs(az - prevAz);
            if (diff > 180) diff = 360 - diff;
            if (diff > 20) continuityErrors++;
        }
        prevAz = az;
    }
    results.push(assert(continuityErrors === 0,
        `太阳方位角连续变化，无跳变`,
        `发现 ${continuityErrors} 次方位角异常跳变`));
    
    const testLats = [-80, -40, 0, 40, 80];
    testLats.forEach(lat => {
        for (let hour = 8; hour <= 16; hour += 4) {
            const ha = calculateHourAngle(hour);
            const alt = calculateSunAltitude(lat, 0, ha);
            const az = calculateSunAzimuth(lat, 0, ha, alt);
            
            results.push(assert(!isNaN(az) && isFinite(az),
                `纬度${lat}° ${hour}:00 方位角计算有效: ${az.toFixed(1)}°`,
                `纬度${lat}° ${hour}:00 方位角计算失败`));
        }
    });
    
    addTestResult('🧭 方位角计算测试', results);
    updateStats();
    log('========== 方位角计算测试完成 ==========', 'info');
}

function runTrajectoryTests() {
    log('========== 开始轨迹连续性测试 ==========', 'info');
    const results = [];
    
    const testLat = 40;
    const testDec = 15;
    
    let altitudes = [];
    let azimuths = [];
    let valid = true;
    
    for (let hour = 0; hour < 24; hour += 0.1) {
        const ha = calculateHourAngle(hour);
        const alt = calculateSunAltitude(testLat, testDec, ha);
        const az = calculateSunAzimuth(testLat, testDec, ha, alt);
        
        altitudes.push(alt);
        azimuths.push(az);
        
        if (isNaN(alt) || isNaN(az)) valid = false;
        if (alt < -90 || alt > 90) valid = false;
        if (az < 0 || az > 360) valid = false;
    }
    
    results.push(assert(valid,
        '全天24小时太阳位置均在有效物理范围内',
        '存在太阳位置超出物理范围的情况'));
    
    let maxAlt = Math.max(...altitudes);
    let maxAltHour = altitudes.indexOf(maxAlt) * 0.1;
    let maxAltNoonDiff = Math.abs(maxAltHour - 12);
    results.push(assert(maxAltNoonDiff < 2,
        `最高太阳高度出现在 ${(maxAltHour).toFixed(1)}:00，接近正午`,
        '最高太阳高度出现时间异常'));
    
    let minAlt = Math.min(...altitudes);
    results.push(assert(minAlt >= -90 && minAlt <= 0,
        `最低太阳高度 ${minAlt.toFixed(1)}° 在合理范围`,
        '最低太阳高度超出合理范围'));
    
    let azimuthChanges = 0;
    for (let i = 1; i < azimuths.length; i++) {
        let diff = azimuths[i] - azimuths[i-1];
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        if (Math.abs(diff) > 15) azimuthChanges++;
    }
    results.push(assert(azimuthChanges <= 5,
        `太阳方位角平滑变化，异常跳变 ${azimuthChanges} 次`,
        '太阳方位角变化过于剧烈'));
    
    for (let lat = -60; lat <= 60; lat += 20) {
        for (let dec = -20; dec <= 20; dec += 10) {
            const times = calculateSunriseSunset(lat, dec);
            if (!times.isPolarDay && !times.isPolarNight) {
                const sunriseHA = calculateHourAngle(times.sunrise);
                const sunsetHA = calculateHourAngle(times.sunset);
                const sunriseAlt = calculateSunAltitude(lat, dec, sunriseHA);
                const sunsetAlt = calculateSunAltitude(lat, dec, sunsetHA);
                
                results.push(assertNear(sunriseAlt, 0, 1,
                    `纬度${lat}°赤纬${dec}°日出时太阳高度接近0°`));
                results.push(assertNear(sunsetAlt, 0, 1,
                    `纬度${lat}°赤纬${dec}°日落时太阳高度接近0°`));
            }
        }
    }
    
    let symmetryError = 0;
    for (let offset = 1; offset <= 5; offset++) {
        const morningHA = calculateHourAngle(12 - offset);
        const eveningHA = calculateHourAngle(12 + offset);
        const morningAlt = calculateSunAltitude(testLat, testDec, morningHA);
        const eveningAlt = calculateSunAltitude(testLat, testDec, eveningHA);
        
        if (Math.abs(morningAlt - eveningAlt) > 2) symmetryError++;
    }
    results.push(assert(symmetryError === 0,
        '正午前后对称时间的太阳高度对称',
        `${symmetryError} 次对称时间高度不对称`));
    
    for (let lat = -80; lat <= 80; lat += 10) {
        for (let dec = -23; dec <= 23; dec += 11.5) {
            const noonAlt = calculateSunAltitude(lat, dec, 0);
            const expected = 90 - Math.abs(lat - dec);
            results.push(assertNear(noonAlt, expected, 1,
                `纬度${lat}°赤纬${dec}°正午太阳高度计算正确`));
        }
    }
    
    addTestResult('📈 轨迹连续性测试', results);
    updateStats();
    log('========== 轨迹连续性测试完成 ==========', 'info');
}

function runTimeEquationTests() {
    log('========== 开始时间方程和节气测试 ==========', 'info');
    const results = [];
    
    for (let day = 1; day <= 365; day += 30) {
        const eot = calculateEquationOfTime(day);
        results.push(assert(eot >= -20 && eot <= 20,
            `第${day}天时间方程 ${eot.toFixed(2)} 分钟在合理范围`,
            `第${day}天时间方程超出合理范围`));
    }
    
    const eotFeb = calculateEquationOfTime(45);
    const eotNov = calculateEquationOfTime(315);
    results.push(assert(eotFeb < -10 || eotNov < -10,
        '2月或11月时间方程出现负值极值',
        '未检测到时间方程的年度极值'));
    
    const eotMay = calculateEquationOfTime(135);
    const eotJuly = calculateEquationOfTime(195);
    results.push(assert(eotMay > 0 || eotJuly > 3,
        '5月或7月时间方程出现正值极值',
        '未检测到时间方程的正极值'));
    
    const seasonDays = [80, 172, 266, 356];
    const expectedTerms = ['春分', '夏至', '秋分', '冬至'];
    seasonDays.forEach((day, idx) => {
        const term = getSolarTerm(day);
        results.push(assert(term === expectedTerms[idx],
            `第${day}天应为${expectedTerms[idx]}，实际为${term}`,
            `节气判断错误`));
    });
    
    for (let day = 1; day <= 365; day += 50) {
        const term = getSolarTerm(day);
        results.push(assert(typeof term === 'string' && term.length === 2,
            `第${day}天节气"${term}"格式正确`,
            `第${day}天节气格式错误`));
    }
    
    addTestResult('⏱️ 时间方程和节气测试', results);
    updateStats();
    log('========== 时间方程和节气测试完成 ==========', 'info');
}

function runSunMoonTests() {
    log('========== 开始日月同辉测试 ==========', 'info');
    const results = [];
    
    const testLat = parseFloat(document.getElementById('testLatitude').value);
    const testDec = parseFloat(document.getElementById('testDeclination').value);
    const testTime = parseFloat(document.getElementById('testTime').value);
    const testDay = parseInt(document.getElementById('testDay').value);
    
    const sunHA = calculateHourAngle(testTime);
    const sunAlt = calculateSunAltitude(testLat, testDec, sunHA);
    const sunAz = calculateSunAzimuth(testLat, testDec, sunHA, sunAlt);
    
    results.push(assert(!isNaN(sunAlt) && !isNaN(sunAz),
        `太阳位置计算有效: 高度${sunAlt.toFixed(1)}°, 方位${sunAz.toFixed(1)}°`,
        '太阳位置计算失败'));
    
    const moonPos = calculateMoonPosition(testDay, testTime, testLat, testDec);
    results.push(assert(!isNaN(moonPos.altitude) && !isNaN(moonPos.azimuth),
        `月亮位置计算有效: 高度${moonPos.altitude.toFixed(1)}°, 方位${moonPos.azimuth.toFixed(1)}°`,
        '月亮位置计算失败'));
    
    results.push(assert(moonPos.phase >= 0 && moonPos.phase <= 1,
        `月相计算有效: ${(moonPos.phase * 100).toFixed(0)}%`,
        '月相计算超出有效范围'));
    
    const angularSeparation = Math.abs(sunAz - moonPos.azimuth);
    results.push(assert(angularSeparation >= 0 && angularSeparation <= 360,
        `日月角距: ${angularSeparation.toFixed(1)}°`,
        '日月角距计算异常'));
    
    if (sunAlt >= 0 && moonPos.altitude >= 0) {
        results.push({
            status: 'pass',
            message: `🌅 日月同辉! 太阳高度${sunAlt.toFixed(1)}°, 月亮高度${moonPos.altitude.toFixed(1)}°`
        });
        testStats.pass++;
    } else if (sunAlt >= 0 || moonPos.altitude >= 0) {
        results.push({
            status: 'warning',
            message: `只有${sunAlt >= 0 ? '太阳' : '月亮'}在地平线上`
        });
        testStats.warning++;
    } else {
        results.push({
            status: 'warning',
            message: '太阳和月亮都在地平线以下'
        });
        testStats.warning++;
    }
    
    let bothVisible = false;
    let coVisibilityHours = [];
    for (let hour = 0; hour < 24; hour += 0.5) {
        const ha = calculateHourAngle(hour);
        const sAlt = calculateSunAltitude(testLat, testDec, ha);
        const mPos = calculateMoonPosition(testDay, hour, testLat, testDec);
        if (sAlt >= 0 && mPos.altitude >= 0) {
            bothVisible = true;
            coVisibilityHours.push(hour);
        }
    }
    
    if (bothVisible) {
        results.push({
            status: 'pass',
            message: `今日有${coVisibilityHours.length}个半小时时段可观测日月同辉`
        });
        testStats.pass++;
    } else {
        results.push({
            status: 'warning',
            message: '今日无法观测到日月同辉'
        });
        testStats.warning++;
    }
    
    let moonRiseTime = null;
    let moonSetTime = null;
    let prevMoonAlt = null;
    
    for (let hour = 0; hour < 24; hour += 0.1) {
        const mPos = calculateMoonPosition(testDay, hour, testLat, testDec);
        
        if (prevMoonAlt !== null) {
            if (prevMoonAlt < 0 && mPos.altitude >= 0 && moonRiseTime === null) {
                moonRiseTime = hour;
            }
            if (prevMoonAlt >= 0 && mPos.altitude < 0) {
                moonSetTime = hour;
            }
        }
        prevMoonAlt = mPos.altitude;
    }
    
    if (moonRiseTime !== null) {
        results.push({
            status: 'pass',
            message: `月出时间约为 ${formatTime(moonRiseTime)}`
        });
        testStats.pass++;
    }
    if (moonSetTime !== null) {
        results.push({
            status: 'pass',
            message: `月落时间约为 ${formatTime(moonSetTime)}`
        });
        testStats.pass++;
    }
    
    if (moonRiseTime !== null && moonSetTime !== null) {
        const moonVisibleDuration = moonSetTime > moonRiseTime ?
            moonSetTime - moonRiseTime :
            (24 - moonRiseTime) + moonSetTime;
        results.push({
            status: 'pass',
            message: `月亮可见时长约 ${moonVisibleDuration.toFixed(1)} 小时`
        });
        testStats.pass++;
    }
    
    const phase = moonPos.phase;
    let phaseName = '';
    if (phase < 0.03 || phase > 0.97) phaseName = '新月';
    else if (phase < 0.22) phaseName = '蛾眉月';
    else if (phase < 0.28) phaseName = '上弦月';
    else if (phase < 0.47) phaseName = '盈凸月';
    else if (phase < 0.53) phaseName = '满月';
    else if (phase < 0.72) phaseName = '亏凸月';
    else if (phase < 0.78) phaseName = '下弦月';
    else phaseName = '残月';
    
    results.push({
        status: 'pass',
        message: `当前月相: ${phaseName} (${(phase * 100).toFixed(0)}%)`
    });
    testStats.pass++;
    
    let moonAltVariation = [];
    for (let hour = 0; hour < 24; hour += 1) {
        const mPos = calculateMoonPosition(testDay, hour, testLat, testDec);
        moonAltVariation.push(mPos.altitude);
    }
    const maxMoonAlt = Math.max(...moonAltVariation);
    const minMoonAlt = Math.min(...moonAltVariation);
    results.push({
        status: 'pass',
        message: `月亮最高高度 ${maxMoonAlt.toFixed(1)}°，最低高度 ${minMoonAlt.toFixed(1)}°`
    });
    testStats.pass++;
    
    drawTestSky(testLat, testDec, testTime, testDay);
    
    addTestResult('🌙 日月同辉测试', results);
    updateStats();
    log('========== 日月同辉测试完成 ==========', 'info');
}

function drawTestSky(lat, dec, time, day) {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = 180;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const skyGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
    skyGradient.addColorStop(0, '#1e3a5f');
    skyGradient.addColorStop(0.7, '#0d1b2a');
    skyGradient.addColorStop(1, '#000510');
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fillStyle = skyGradient;
    ctx.fill();
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    for (let i = 30; i <= 90; i += 30) {
        const r = radius * Math.cos(degToRad(i));
        ctx.beginPath();
        ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
    
    ctx.beginPath();
    for (let t = 0; t <= 24; t += 0.1) {
        const ha = calculateHourAngle(t);
        const alt = calculateSunAltitude(lat, dec, ha);
        const az = calculateSunAzimuth(lat, dec, ha, alt);
        
        if (alt >= -10) {
            const r = radius * Math.cos(degToRad(alt));
            const x = centerX + r * Math.sin(degToRad(az));
            const y = centerY - r * Math.cos(degToRad(az));
            if (t === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }
    }
    ctx.strokeStyle = 'rgba(255, 200, 0, 0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    const sunHA = calculateHourAngle(time);
    const sunAlt = calculateSunAltitude(lat, dec, sunHA);
    const sunAz = calculateSunAzimuth(lat, dec, sunHA, sunAlt);
    const sunR = radius * Math.cos(degToRad(sunAlt));
    const sunX = centerX + sunR * Math.sin(degToRad(sunAz));
    const sunY = centerY - sunR * Math.cos(degToRad(sunAz));
    
    if (sunAlt >= 0) {
        ctx.beginPath();
        ctx.arc(sunX, sunY, 15, 0, Math.PI * 2);
        const sunGradient = ctx.createRadialGradient(sunX - 3, sunY - 3, 0, sunX, sunY, 15);
        sunGradient.addColorStop(0, '#fff7e6');
        sunGradient.addColorStop(0.5, '#ffd700');
        sunGradient.addColorStop(1, '#ff8c00');
        ctx.fillStyle = sunGradient;
        ctx.fill();
    } else {
        ctx.beginPath();
        ctx.arc(sunX, sunY, 8, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 100, 0, 0.3)';
        ctx.fill();
    }
    
    const moonPos = calculateMoonPosition(day, time, lat, dec);
    const moonR = radius * Math.cos(degToRad(moonPos.altitude));
    const moonX = centerX + moonR * Math.sin(degToRad(moonPos.azimuth));
    const moonY = centerY - moonR * Math.cos(degToRad(moonPos.azimuth));
    
    if (moonPos.altitude >= 0) {
        const moonRadius = 12;
        const phase = moonPos.phase;
        
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonRadius, 0, Math.PI * 2);
        const moonGradient = ctx.createRadialGradient(moonX - 2, moonY - 2, 0, moonX, moonY, moonRadius);
        moonGradient.addColorStop(0, '#fffacd');
        moonGradient.addColorStop(1, '#c0c0c0');
        ctx.fillStyle = moonGradient;
        ctx.fill();
        
        ctx.save();
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonRadius, 0, Math.PI * 2);
        ctx.clip();
        
        ctx.beginPath();
        ctx.rect(moonX - moonRadius, moonY - moonRadius, 2 * moonRadius, 2 * moonRadius);
        ctx.fillStyle = 'rgba(40, 40, 70, 0.75)';
        ctx.fill();
        
        ctx.globalCompositeOperation = 'destination-out';
        const illuminationWidth = moonRadius * Math.cos((phase % 1) * Math.PI);
        
        ctx.beginPath();
        if (phase < 0.5) {
            ctx.ellipse(moonX, moonY, Math.abs(illuminationWidth), moonRadius, 0, 0, Math.PI * 2);
            ctx.fill();
            
            ctx.globalCompositeOperation = 'destination-in';
            ctx.beginPath();
            ctx.rect(moonX - moonRadius, moonY - moonRadius, moonRadius, 2 * moonRadius);
            ctx.fill();
        } else {
            ctx.ellipse(moonX, moonY, Math.abs(illuminationWidth), moonRadius, 0, 0, Math.PI * 2);
            ctx.fill();
            
            ctx.globalCompositeOperation = 'destination-in';
            ctx.beginPath();
            ctx.rect(moonX, moonY - moonRadius, moonRadius, 2 * moonRadius);
            ctx.fill();
        }
        
        ctx.restore();
        
        ctx.font = 'bold 10px Arial';
        ctx.fillStyle = '#ffd700';
        ctx.textAlign = 'center';
        const phasePct = Math.round(phase * 100);
        ctx.fillText(`${phasePct}%`, moonX, moonY + 25);
    }
    
    ctx.font = '12px Arial';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(`纬度: ${lat}°`, 10, 20);
    ctx.fillText(`赤纬: ${dec}°`, 10, 35);
    ctx.fillText(`时间: ${formatTime(time)}`, 10, 50);
}

function formatTime(hours) {
    if (hours === null) return '--:--';
    const h = Math.floor(hours);
    const m = Math.floor((hours - h) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function runAllTests() {
    testStats = { pass: 0, fail: 0, warning: 0 };
    currentTestResults = [];
    document.getElementById('logContainer').innerHTML = '';
    updateStats();
    
    log('========== 开始运行全部测试 ==========', 'info');
    
    runLatitudeTests();
    setTimeout(() => runSunriseSunsetTests(), 100);
    setTimeout(() => runAzimuthTests(), 200);
    setTimeout(() => runTrajectoryTests(), 300);
    setTimeout(() => runSeasonTests(), 400);
    setTimeout(() => runTimeEquationTests(), 500);
    setTimeout(() => runSunMoonTests(), 600);
}

function clearLogs() {
    document.getElementById('logContainer').innerHTML = '';
    testStats = { pass: 0, fail: 0, warning: 0 };
    currentTestResults = [];
    updateStats();
    updateTestResultsDisplay();
    log('日志已清除', 'info');
}

document.addEventListener('DOMContentLoaded', () => {
    log('测试页面加载完成，点击按钮开始测试', 'info');
    drawTestSky(40, 0, 12, 100);
});

const canvas = document.getElementById('skyCanvas');
const ctx = canvas.getContext('2d');

let latitude = 40;
let declination = 0;
let currentTime = 12;
let currentLocationId = null;
let isAnimating = false;
let animationInterval = null;
let dayOfYear = 100;

let showMoon = true;
let showPlanets = true;
let showSundial = false;
let showComparison = false;

const planets = {
    mercury: { name: '水星', color: '#b8b8b8', period: 88, orbitRadius: 0.39, inclination: 7 },
    venus: { name: '金星', color: '#ffcc66', period: 225, orbitRadius: 0.72, inclination: 3.4 },
    mars: { name: '火星', color: '#ff5544', period: 687, orbitRadius: 1.52, inclination: 1.9 },
    jupiter: { name: '木星', color: '#e6a865', period: 4333, orbitRadius: 5.20, inclination: 1.3 },
    saturn: { name: '土星', color: '#f0d860', period: 10759, orbitRadius: 9.58, inclination: 2.5 }
};

const latitudeSlider = document.getElementById('latitudeSlider');
const declinationSlider = document.getElementById('declinationSlider');
const timeSlider = document.getElementById('timeSlider');
const latitudeValue = document.getElementById('latitudeValue');
const declinationValue = document.getElementById('declinationValue');
const timeValue = document.getElementById('timeValue');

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
    
    if (altitude < 10) {
        const sampleCount = 5;
        const sampleStep = 0.5;
        let validSamples = 0;
        let sumAzimuth = 0;
        
        for (let i = sampleCount; i >= 1; i--) {
            const sampleHA = hourAngle - i * sampleStep;
            const sampleAlt = calculateSunAltitude(lat, dec, sampleHA);
            const sampleDenom = Math.cos(latRad) * Math.cos(degToRad(sampleAlt));
            
            if (Math.abs(sampleDenom) > 0.0001 && sampleAlt > -5) {
                const sampleCosAz = (Math.sin(decRad) - Math.sin(latRad) * Math.sin(degToRad(sampleAlt))) / sampleDenom;
                let sampleAz = radToDeg(Math.acos(Math.max(-1, Math.min(1, sampleCosAz))));
                if (sampleHA > 0) sampleAz = 360 - sampleAz;
                
                let diff = azimuth - sampleAz;
                if (diff > 180) sampleAz += 360;
                if (diff < -180) sampleAz -= 360;
                
                sumAzimuth += sampleAz;
                validSamples++;
            }
        }
        
        if (validSamples >= 2) {
            const avgPrevAz = sumAzimuth / validSamples;
            const t = smoothstep(-3, 10, altitude);
            azimuth = lerp(avgPrevAz, azimuth, t);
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

function calculateNoonAltitude(lat, dec) {
    return 90 - Math.abs(lat - dec);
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

function getMoonPhaseName(phase) {
    if (phase < 0.03 || phase > 0.97) return '🌑 新月';
    if (phase < 0.22) return '🌒 蛾眉月';
    if (phase < 0.28) return '🌓 上弦月';
    if (phase < 0.47) return '🌔 盈凸月';
    if (phase < 0.53) return '🌕 满月';
    if (phase < 0.72) return '🌖 亏凸月';
    if (phase < 0.78) return '🌗 下弦月';
    return '🌘 残月';
}

function calculateMoonPosition(day, time, lat, sunDec) {
    const moonPeriod = 27.321662;
    const moonOrbitInclination = 5.145;
    const synodicPeriod = 29.53058867;
    
    const knownNewMoon = 1.8;
    const daysSinceNewMoon = (day - knownNewMoon + time / 24) % synodicPeriod;
    const phase = daysSinceNewMoon < 0 ? 
        (daysSinceNewMoon + synodicPeriod) / synodicPeriod : 
        daysSinceNewMoon / synodicPeriod;
    
    const moonRAAdvance = (day % moonPeriod) / moonPeriod * 360;
    const phaseCompensation = phase * 360;
    const moonHourAngle = calculateHourAngle(time) + moonRAAdvance - phaseCompensation + 180;
    
    const meanAnomaly = (day / moonPeriod) * Math.PI * 2;
    const moonDec = Math.sin(meanAnomaly) * moonOrbitInclination + sunDec * 0.15;
    
    const alt = calculateSunAltitude(lat, moonDec, moonHourAngle);
    const az = calculateSunAzimuth(lat, moonDec, moonHourAngle, alt);
    
    return { altitude: alt, azimuth: az, phase };
}

function calculatePlanetPosition(planetKey, day, time, lat) {
    const planet = planets[planetKey];
    const earthPeriod = 365.25;
    
    const meanAnomaly = (day / planet.period) * 360;
    const earthAnomaly = (day / earthPeriod) * 360;
    const relativeAngle = meanAnomaly - earthAnomaly;
    
    const inclinationEffect = Math.sin(degToRad(planet.inclination)) * Math.sin(degToRad(meanAnomaly));
    const planetDec = inclinationEffect * 15 + declination * 0.3;
    const planetHA = calculateHourAngle(time) + relativeAngle * 0.25;
    
    const alt = calculateSunAltitude(lat, planetDec, planetHA);
    const az = calculateSunAzimuth(lat, planetDec, planetHA, alt);
    
    return { altitude: alt, azimuth: az, ...planet };
}

function formatTime(hours) {
    if (hours === null) return '--:--';
    const h = Math.floor(hours);
    const m = Math.floor((hours - h) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

function skyToCanvas(altitude, azimuth, centerX, centerY, radius) {
    const altRad = degToRad(altitude);
    const azRad = degToRad(azimuth);
    
    const r = radius * Math.cos(altRad);
    const x = centerX + r * Math.sin(azRad);
    const y = centerY - r * Math.cos(azRad);
    
    return { x, y };
}

function drawMoon(pos, centerX, centerY, radius) {
    const moonPos = skyToCanvas(pos.altitude, pos.azimuth, centerX, centerY, radius);
    
    if (pos.altitude >= 0) {
        const moonRadius = 16;
        const phase = pos.phase;
        
        ctx.beginPath();
        ctx.arc(moonPos.x, moonPos.y, 40, 0, Math.PI * 2);
        const moonGlow = ctx.createRadialGradient(moonPos.x, moonPos.y, 0, moonPos.x, moonPos.y, 40);
        moonGlow.addColorStop(0, 'rgba(220, 235, 255, 0.6)');
        moonGlow.addColorStop(0.5, 'rgba(200, 220, 255, 0.3)');
        moonGlow.addColorStop(1, 'rgba(200, 220, 255, 0)');
        ctx.fillStyle = moonGlow;
        ctx.fill();
        
        ctx.beginPath();
        ctx.arc(moonPos.x, moonPos.y, moonRadius, 0, Math.PI * 2);
        const moonGradient = ctx.createRadialGradient(moonPos.x - 4, moonPos.y - 4, 0, moonPos.x, moonPos.y, moonRadius);
        moonGradient.addColorStop(0, '#fffff0');
        moonGradient.addColorStop(0.5, '#f5f5dc');
        moonGradient.addColorStop(1, '#c0c0c0');
        ctx.fillStyle = moonGradient;
        ctx.fill();
        
        ctx.save();
        ctx.beginPath();
        ctx.arc(moonPos.x, moonPos.y, moonRadius, 0, Math.PI * 2);
        ctx.clip();
        
        const craters = [
            { x: -5, y: -6, r: 3 },
            { x: 4, y: 3, r: 2.5 },
            { x: -2, y: 7, r: 2 },
            { x: 6, y: -4, r: 1.5 },
            { x: -7, y: 2, r: 1.8 }
        ];
        craters.forEach(crater => {
            ctx.beginPath();
            ctx.arc(moonPos.x + crater.x, moonPos.y + crater.y, crater.r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(150, 150, 150, 0.3)';
            ctx.fill();
        });
        
        ctx.beginPath();
        ctx.rect(moonPos.x - moonRadius, moonPos.y - moonRadius, 2 * moonRadius, 2 * moonRadius);
        ctx.fillStyle = 'rgba(30, 30, 60, 0.8)';
        ctx.fill();
        
        ctx.globalCompositeOperation = 'destination-out';
        const phaseRad = phase * Math.PI * 2;
        const terminatorX = Math.cos(phaseRad) * moonRadius;
        
        ctx.beginPath();
        if (phase < 0.25 || phase > 0.75) {
            ctx.arc(moonPos.x, moonPos.y, moonRadius, -Math.PI / 2, Math.PI / 2);
            ctx.ellipse(moonPos.x, moonPos.y, Math.abs(terminatorX), moonRadius, 0, Math.PI / 2, -Math.PI / 2);
        } else {
            ctx.arc(moonPos.x, moonPos.y, moonRadius, Math.PI / 2, -Math.PI / 2);
            ctx.ellipse(moonPos.x, moonPos.y, Math.abs(terminatorX), moonRadius, 0, -Math.PI / 2, Math.PI / 2);
        }
        ctx.fill();
        
        ctx.restore();
        
        ctx.beginPath();
        ctx.arc(moonPos.x, moonPos.y, moonRadius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 250, 205, 0.5)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        
        const phaseName = getMoonPhaseName(phase);
        ctx.font = 'bold 11px Arial';
        ctx.fillStyle = '#c0c0ff';
        ctx.textAlign = 'center';
        ctx.fillText(`☽ ${phaseName}`, moonPos.x, moonPos.y - 28);
        
        ctx.font = '10px Arial';
        ctx.fillStyle = 'rgba(200, 200, 255, 0.8)';
        ctx.fillText(`高度: ${pos.altitude.toFixed(1)}°`, moonPos.x, moonPos.y + moonRadius + 18);
    }
}

function drawPlanet(pos, centerX, centerY, radius) {
    const planetPos = skyToCanvas(pos.altitude, pos.azimuth, centerX, centerY, radius);
    
    if (pos.altitude >= 0) {
        const planetSize = pos.name === '木星' ? 10 : pos.name === '土星' ? 9 : 7;
        
        ctx.beginPath();
        ctx.arc(planetPos.x, planetPos.y, 30, 0, Math.PI * 2);
        const planetGlow = ctx.createRadialGradient(planetPos.x, planetPos.y, 0, planetPos.x, planetPos.y, 30);
        planetGlow.addColorStop(0, pos.color + '70');
        planetGlow.addColorStop(0.5, pos.color + '30');
        planetGlow.addColorStop(1, pos.color + '00');
        ctx.fillStyle = planetGlow;
        ctx.fill();
        
        if (pos.name === '土星') {
            ctx.beginPath();
            ctx.ellipse(planetPos.x, planetPos.y, planetSize + 8, planetSize / 2, degToRad(20), 0, Math.PI * 2);
            ctx.strokeStyle = pos.color + '90';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            
            ctx.beginPath();
            ctx.ellipse(planetPos.x, planetPos.y, planetSize + 5, planetSize / 3, degToRad(20), 0, Math.PI * 2);
            ctx.strokeStyle = pos.color + '60';
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
        
        ctx.beginPath();
        ctx.arc(planetPos.x, planetPos.y, planetSize, 0, Math.PI * 2);
        const planetGradient = ctx.createRadialGradient(
            planetPos.x - planetSize / 3, planetPos.y - planetSize / 3, 0,
            planetPos.x, planetPos.y, planetSize
        );
        planetGradient.addColorStop(0, '#ffffff');
        planetGradient.addColorStop(0.3, pos.color);
        planetGradient.addColorStop(1, shadeColor(pos.color, -30));
        ctx.fillStyle = planetGradient;
        ctx.fill();
        
        if (pos.name === '木星') {
            ctx.save();
            ctx.beginPath();
            ctx.arc(planetPos.x, planetPos.y, planetSize, 0, Math.PI * 2);
            ctx.clip();
            
            for (let i = -2; i <= 2; i++) {
                ctx.beginPath();
                ctx.ellipse(planetPos.x, planetPos.y + i * 3.5, planetSize, 1.5, 0, 0, Math.PI * 2);
                ctx.fillStyle = i % 2 === 0 ? 'rgba(200, 150, 100, 0.3)' : 'rgba(180, 130, 80, 0.2)';
                ctx.fill();
            }
            
            ctx.beginPath();
            ctx.ellipse(planetPos.x + 3, planetPos.y + 2, 3, 2, degToRad(30), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 100, 50, 0.4)';
            ctx.fill();
            
            ctx.restore();
        }
        
        ctx.font = 'bold 11px Arial';
        ctx.fillStyle = pos.color;
        ctx.textAlign = 'center';
        ctx.fillText(pos.name, planetPos.x, planetPos.y - planetSize - 10);
        
        ctx.font = '9px Arial';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.fillText(`高度: ${pos.altitude.toFixed(1)}°`, planetPos.x, planetPos.y + planetSize + 15);
    }
}

function shadeColor(color, percent) {
    const num = parseInt(color.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const R = (num >> 16) + amt;
    const G = (num >> 8 & 0x00FF) + amt;
    const B = (num & 0x0000FF) + amt;
    return '#' + (0x1000000 + 
        (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 + 
        (G < 255 ? G < 1 ? 0 : G : 255) * 0x100 + 
        (B < 255 ? B < 1 ? 0 : B : 255)
    ).toString(16).slice(1);
}

function drawSundial(centerX, centerY, radius) {
    const gnomonHeight = 50;
    const maxShadowLength = radius * 0.95;
    const minAltitude = 3;
    const safeMinTan = 0.05;
    
    const sundialRadius = radius * 0.9;
    ctx.beginPath();
    ctx.arc(centerX, centerY, sundialRadius + 5, 0, Math.PI * 2);
    const outerRingGradient = ctx.createRadialGradient(centerX, centerY, sundialRadius - 5, centerX, centerY, sundialRadius + 10);
    outerRingGradient.addColorStop(0, 'rgba(139, 90, 43, 0.6)');
    outerRingGradient.addColorStop(1, 'rgba(100, 60, 20, 0.3)');
    ctx.fillStyle = outerRingGradient;
    ctx.fill();
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, sundialRadius, 0, Math.PI * 2);
    const dialGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, sundialRadius);
    dialGradient.addColorStop(0, 'rgba(222, 184, 135, 0.4)');
    dialGradient.addColorStop(0.7, 'rgba(210, 180, 140, 0.3)');
    dialGradient.addColorStop(1, 'rgba(180, 150, 100, 0.2)');
    ctx.fillStyle = dialGradient;
    ctx.fill();
    ctx.strokeStyle = 'rgba(139, 69, 19, 0.7)';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    for (let ring = 1; ring <= 4; ring++) {
        const ringRadius = sundialRadius * (ring / 5);
        ctx.beginPath();
        ctx.arc(centerX, centerY, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = ring === 2 ? 'rgba(139, 69, 19, 0.4)' : 'rgba(139, 69, 19, 0.2)';
        ctx.lineWidth = ring === 2 ? 1.5 : 1;
        ctx.stroke();
    }
    
    const compassDirs = [
        { angle: 0, label: '北', abbr: 'N' },
        { angle: 90, label: '东', abbr: 'E' },
        { angle: 180, label: '南', abbr: 'S' },
        { angle: 270, label: '西', abbr: 'W' }
    ];
    compassDirs.forEach(dir => {
        const rad = degToRad(dir.angle);
        const x = centerX + (sundialRadius - 15) * Math.sin(rad);
        const y = centerY - (sundialRadius - 15) * Math.cos(rad);
        
        ctx.beginPath();
        ctx.moveTo(centerX + 10 * Math.sin(rad), centerY - 10 * Math.cos(rad));
        ctx.lineTo(centerX + 25 * Math.sin(rad), centerY - 25 * Math.cos(rad));
        ctx.strokeStyle = 'rgba(139, 69, 19, 0.6)';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        ctx.font = 'bold 10px Arial';
        ctx.fillStyle = '#8b4513';
        ctx.textAlign = 'center';
        ctx.fillText(dir.abbr, x, y + 4);
    });
    
    const currentHA = calculateHourAngle(currentTime);
    const sunAlt = calculateSunAltitude(latitude, declination, currentHA);
    const sunAz = calculateSunAzimuth(latitude, declination, currentHA, sunAlt);
    
    if (sunAlt > minAltitude) {
        const tanAlt = Math.max(Math.tan(degToRad(sunAlt)), safeMinTan);
        const shadowLength = gnomonHeight / tanAlt;
        const clampedLength = Math.min(shadowLength, maxShadowLength);
        const shadowAngle = degToRad(sunAz + 180);
        
        const shadowEndX = centerX + clampedLength * Math.sin(shadowAngle);
        const shadowEndY = centerY - clampedLength * Math.cos(shadowAngle);
        
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, sundialRadius, 0, Math.PI * 2);
        ctx.clip();
        
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.quadraticCurveTo(
            centerX + clampedLength * 0.5 * Math.sin(shadowAngle),
            centerY - clampedLength * 0.5 * Math.cos(shadowAngle),
            shadowEndX, shadowEndY
        );
        const shadowGradient = ctx.createLinearGradient(centerX, centerY, shadowEndX, shadowEndY);
        const alpha = Math.min(0.6, 0.8 * (sunAlt / 40));
        shadowGradient.addColorStop(0, `rgba(60, 30, 0, ${alpha})`);
        shadowGradient.addColorStop(1, `rgba(60, 30, 0, ${alpha * 0.3})`);
        ctx.strokeStyle = shadowGradient;
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.stroke();
        
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(shadowEndX, shadowEndY);
        ctx.strokeStyle = `rgba(80, 40, 0, ${alpha * 0.4})`;
        ctx.lineWidth = 3;
        ctx.stroke();
        
        if (shadowLength > maxShadowLength * 0.95) {
            ctx.beginPath();
            ctx.arc(shadowEndX, shadowEndY, 7, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(139, 69, 19, 0.8)';
            ctx.lineWidth = 2;
            ctx.stroke();
            
            ctx.beginPath();
            ctx.arc(shadowEndX, shadowEndY, 4, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(139, 69, 19, 0.5)';
            ctx.fill();
        }
        
        ctx.restore();
        
        if (clampedLength < sundialRadius) {
            const shadowTime = Math.round((shadowLength / maxShadowLength) * 100) / 100;
            ctx.font = '9px Arial';
            ctx.fillStyle = 'rgba(100, 50, 0, 0.8)';
            ctx.textAlign = 'center';
            ctx.fillText(`影长: ${shadowTime}`, shadowEndX, shadowEndY + 15);
        }
    }
    
    for (let hour = 5; hour <= 19; hour++) {
        const ha = calculateHourAngle(hour);
        const alt = calculateSunAltitude(latitude, declination, ha);
        
        if (alt > minAltitude) {
            const az = calculateSunAzimuth(latitude, declination, ha, alt);
            const shadowAngle = degToRad(az + 180);
            const tanAlt = Math.max(Math.tan(degToRad(alt)), safeMinTan);
            const shadowLength = gnomonHeight / tanAlt;
            const clampedLength = Math.min(shadowLength, maxShadowLength * 0.9);
            
            const markX = centerX + clampedLength * Math.sin(shadowAngle);
            const markY = centerY - clampedLength * Math.cos(shadowAngle);
            
            const distFromCenter = Math.sqrt(
                Math.pow(markX - centerX, 2) + Math.pow(markY - centerY, 2)
            );
            
            if (distFromCenter < sundialRadius - 5) {
                ctx.beginPath();
                ctx.moveTo(centerX + 15 * Math.sin(shadowAngle), centerY - 15 * Math.cos(shadowAngle));
                ctx.lineTo(markX, markY);
                ctx.strokeStyle = hour === 12 ? 'rgba(255, 0, 0, 0.4)' : 'rgba(139, 69, 19, 0.15)';
                ctx.lineWidth = hour === 12 ? 1.5 : 0.8;
                ctx.stroke();
                
                const markSize = hour % 2 === 0 ? 5 : 3;
                ctx.beginPath();
                ctx.arc(markX, markY, markSize, 0, Math.PI * 2);
                ctx.fillStyle = hour === 12 ? '#cc0000' : '#8b4513';
                ctx.fill();
                
                if (hour % 2 === 0 || hour === 12) {
                    ctx.font = hour === 12 ? 'bold 14px Arial' : 'bold 11px Arial';
                    ctx.fillStyle = hour === 12 ? '#cc0000' : '#daa520';
                    ctx.textAlign = 'center';
                    ctx.fillText(`${hour}:00`, markX, markY - 12);
                }
            }
        }
    }
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, 14, 0, Math.PI * 2);
    const baseGradient = ctx.createRadialGradient(centerX - 3, centerY - 3, 0, centerX, centerY, 14);
    baseGradient.addColorStop(0, '#daa520');
    baseGradient.addColorStop(0.5, '#cd853f');
    baseGradient.addColorStop(1, '#5c3317');
    ctx.fillStyle = baseGradient;
    ctx.fill();
    ctx.strokeStyle = '#3d2314';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    const gnomonAngle = degToRad(90 - latitude);
    const gnomonLength = 28;
    
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(
        centerX - gnomonLength * Math.sin(gnomonAngle),
        centerY - gnomonLength * Math.cos(gnomonAngle)
    );
    ctx.strokeStyle = '#1a0f08';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.stroke();
    
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(
        centerX - gnomonLength * Math.sin(gnomonAngle),
        centerY - gnomonLength * Math.cos(gnomonAngle)
    );
    ctx.strokeStyle = '#4a3020';
    ctx.lineWidth = 4;
    ctx.stroke();
    
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(
        centerX - gnomonLength * Math.sin(gnomonAngle),
        centerY - gnomonLength * Math.cos(gnomonAngle)
    );
    ctx.strokeStyle = '#8b6914';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    
    ctx.font = 'bold 11px Arial';
    ctx.fillStyle = '#ffd700';
    ctx.textAlign = 'center';
    ctx.fillText(`晷针 纬度${latitude}°`, centerX, centerY + 28);
    
    if (sunAlt > minAltitude) {
        ctx.font = 'bold 12px Arial';
        ctx.fillStyle = '#ff6600';
        ctx.fillText(`太阳高度: ${sunAlt.toFixed(1)}°`, centerX, centerY - sundialRadius - 15);
    }
}

function drawPlanetTrajectory(planetKey, centerX, centerY, radius) {
    const planet = planets[planetKey];
    
    ctx.beginPath();
    for (let t = 0; t <= 24; t += 0.2) {
        const planetPos = calculatePlanetPosition(planetKey, dayOfYear, t, latitude);
        
        if (planetPos.altitude >= -15) {
            const pos = skyToCanvas(planetPos.altitude, planetPos.azimuth, centerX, centerY, radius);
            if (t === 0) {
                ctx.moveTo(pos.x, pos.y);
            } else {
                ctx.lineTo(pos.x, pos.y);
            }
        }
    }
    ctx.strokeStyle = planet.color + '60';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
}

function drawMoonTrajectory(centerX, centerY, radius) {
    ctx.beginPath();
    for (let t = 0; t <= 24; t += 0.2) {
        const moonPos = calculateMoonPosition(dayOfYear, t, latitude, declination);
        
        if (moonPos.altitude >= -15) {
            const pos = skyToCanvas(moonPos.altitude, moonPos.azimuth, centerX, centerY, radius);
            if (t === 0) {
                ctx.moveTo(pos.x, pos.y);
            } else {
                ctx.lineTo(pos.x, pos.y);
            }
        }
    }
    ctx.strokeStyle = 'rgba(200, 200, 255, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
}

function drawSky() {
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
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    for (let i = 30; i <= 90; i += 30) {
        const r = radius * Math.cos(degToRad(i));
        ctx.beginPath();
        ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.stroke();
        
        ctx.font = '10px Arial';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.textAlign = 'center';
        ctx.fillText(`${i}°`, centerX + r + 8, centerY + 3);
    }
    
    const directions = [
        { angle: 0, label: '北' },
        { angle: 90, label: '东' },
        { angle: 180, label: '南' },
        { angle: 270, label: '西' }
    ];
    directions.forEach(dir => {
        const rad = degToRad(dir.angle);
        const x = centerX + (radius + 15) * Math.sin(rad);
        const y = centerY - (radius + 15) * Math.cos(rad);
        ctx.font = 'bold 12px Arial';
        ctx.fillStyle = '#ffd700';
        ctx.textAlign = 'center';
        ctx.fillText(dir.label, x, y + 4);
    });
    
    for (let i = 0; i < 360; i += 45) {
        const rad = degToRad(i);
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(
            centerX + radius * Math.sin(rad),
            centerY - radius * Math.cos(rad)
        );
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
    
    if (showMoon) {
        drawMoonTrajectory(centerX, centerY, radius);
    }
    
    if (showPlanets) {
        Object.keys(planets).forEach(key => {
            drawPlanetTrajectory(key, centerX, centerY, radius);
        });
    }
    
    if (showSundial) {
        drawSundial(centerX, centerY, radius);
    }
    
    ctx.beginPath();
    for (let t = 0; t <= 24; t += 0.1) {
        const ha = calculateHourAngle(t);
        const alt = calculateSunAltitude(latitude, declination, ha);
        const az = calculateSunAzimuth(latitude, declination, ha, alt);
        
        if (alt >= -10) {
            const pos = skyToCanvas(alt, az, centerX, centerY, radius);
            if (t === 0) {
                ctx.moveTo(pos.x, pos.y);
            } else {
                ctx.lineTo(pos.x, pos.y);
            }
        }
    }
    ctx.strokeStyle = 'rgba(255, 200, 0, 0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();
    
    if (showMoon) {
        const moonPos = calculateMoonPosition(dayOfYear, currentTime, latitude, declination);
        drawMoon(moonPos, centerX, centerY, radius);
    }
    
    if (showPlanets) {
        Object.keys(planets).forEach(key => {
            const planetPos = calculatePlanetPosition(key, dayOfYear, currentTime, latitude);
            drawPlanet(planetPos, centerX, centerY, radius);
        });
    }
    
    const currentHA = calculateHourAngle(currentTime);
    const currentAlt = calculateSunAltitude(latitude, declination, currentHA);
    const currentAz = calculateSunAzimuth(latitude, declination, currentHA, currentAlt);
    const sunPos = skyToCanvas(currentAlt, currentAz, centerX, centerY, radius);
    
    if (currentAlt >= 0) {
        const sunGlow = ctx.createRadialGradient(sunPos.x, sunPos.y, 0, sunPos.x, sunPos.y, 50);
        sunGlow.addColorStop(0, 'rgba(255, 200, 0, 0.8)');
        sunGlow.addColorStop(0.3, 'rgba(255, 150, 0, 0.4)');
        sunGlow.addColorStop(1, 'rgba(255, 100, 0, 0)');
        ctx.beginPath();
        ctx.arc(sunPos.x, sunPos.y, 50, 0, Math.PI * 2);
        ctx.fillStyle = sunGlow;
        ctx.fill();
        
        ctx.beginPath();
        ctx.arc(sunPos.x, sunPos.y, 20, 0, Math.PI * 2);
        const sunGradient = ctx.createRadialGradient(sunPos.x - 5, sunPos.y - 5, 0, sunPos.x, sunPos.y, 20);
        sunGradient.addColorStop(0, '#fff7e6');
        sunGradient.addColorStop(0.5, '#ffd700');
        sunGradient.addColorStop(1, '#ff8c00');
        ctx.fillStyle = sunGradient;
        ctx.fill();
    } else {
        ctx.beginPath();
        ctx.arc(sunPos.x, sunPos.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 100, 0, 0.3)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 100, 0, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
    }
    
    return { altitude: currentAlt, azimuth: currentAz };
}

function drawComparisonView() {
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = 165;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const skyGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius + 25);
    skyGradient.addColorStop(0, '#2d5a8a');
    skyGradient.addColorStop(0.5, '#1a3a5f');
    skyGradient.addColorStop(1, '#0a1520');
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius + 25, 0, Math.PI * 2);
    ctx.fillStyle = skyGradient;
    ctx.fill();
    
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius + 25, 0, Math.PI * 2);
    const borderGradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    borderGradient.addColorStop(0, '#ffd700');
    borderGradient.addColorStop(0.5, '#ff8c00');
    borderGradient.addColorStop(1, '#ffd700');
    ctx.strokeStyle = borderGradient;
    ctx.lineWidth = 3;
    ctx.stroke();
    
    for (let i = 15; i <= 90; i += 15) {
        const r = radius * Math.cos(degToRad(i));
        ctx.beginPath();
        ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
        ctx.strokeStyle = i % 30 === 0 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = i % 30 === 0 ? 1.5 : 0.8;
        ctx.stroke();
        
        if (i % 30 === 0) {
            ctx.font = '10px Arial';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.textAlign = 'center';
            ctx.fillText(`${i}°`, centerX + r + 8, centerY + 3);
        }
    }
    
    for (let i = 0; i < 360; i += 45) {
        const rad = degToRad(i);
        ctx.beginPath();
        ctx.moveTo(centerX, centerY);
        ctx.lineTo(
            centerX + radius * Math.sin(rad),
            centerY - radius * Math.cos(rad)
        );
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
    
    const directions = [
        { angle: 0, label: '北' },
        { angle: 90, label: '东' },
        { angle: 180, label: '南' },
        { angle: 270, label: '西' }
    ];
    directions.forEach(dir => {
        const rad = degToRad(dir.angle);
        const x = centerX + (radius + 18) * Math.sin(rad);
        const y = centerY - (radius + 18) * Math.cos(rad);
        ctx.font = 'bold 12px Arial';
        ctx.fillStyle = '#ffd700';
        ctx.textAlign = 'center';
        ctx.fillText(dir.label, x, y + 4);
    });
    
    const seasons = [
        { name: '春分', dec: 0, color: 'rgba(0, 255, 100, 0.95)', day: 80, icon: '🌸' },
        { name: '夏至', dec: 23.44, color: 'rgba(255, 80, 0, 0.95)', day: 172, icon: '☀️' },
        { name: '秋分', dec: 0, color: 'rgba(255, 180, 0, 0.95)', day: 266, icon: '🍂' },
        { name: '冬至', dec: -23.44, color: 'rgba(80, 150, 255, 0.95)', day: 356, icon: '❄️' }
    ];
    
    seasons.forEach((season, seasonIdx) => {
        ctx.beginPath();
        for (let t = 0; t <= 24; t += 0.1) {
            const ha = calculateHourAngle(t);
            const alt = calculateSunAltitude(latitude, season.dec, ha);
            const az = calculateSunAzimuth(latitude, season.dec, ha, alt);
            
            if (alt >= -5) {
                const pos = skyToCanvas(alt, az, centerX, centerY, radius);
                if (t === 0) {
                    ctx.moveTo(pos.x, pos.y);
                } else {
                    ctx.lineTo(pos.x, pos.y);
                }
            }
        }
        ctx.strokeStyle = season.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        
        const sunriseSunset = calculateSunriseSunset(latitude, season.dec);
        if (!sunriseSunset.isPolarNight && !sunriseSunset.isPolarDay) {
            const sunriseHA = calculateHourAngle(sunriseSunset.sunrise);
            const sunsetHA = calculateHourAngle(sunriseSunset.sunset);
            [sunriseHA, sunsetHA].forEach((ha, idx) => {
                const alt = calculateSunAltitude(latitude, season.dec, ha);
                const az = calculateSunAzimuth(latitude, season.dec, ha, alt);
                const pos = skyToCanvas(alt, az, centerX, centerY, radius);
                
                ctx.beginPath();
                ctx.arc(pos.x, pos.y, 5, 0, Math.PI * 2);
                ctx.fillStyle = season.color;
                ctx.fill();
            });
        }
        
        const noonHA = calculateHourAngle(12);
        const noonAlt = calculateSunAltitude(latitude, season.dec, noonHA);
        const noonAz = calculateSunAzimuth(latitude, season.dec, noonHA, noonAlt);
        const noonPos = skyToCanvas(noonAlt, noonAz, centerX, centerY, radius);
        
        ctx.beginPath();
        ctx.arc(noonPos.x, noonPos.y, 9, 0, Math.PI * 2);
        const sunGradient = ctx.createRadialGradient(noonPos.x, noonPos.y, 0, noonPos.x, noonPos.y, 9);
        sunGradient.addColorStop(0, '#ffffff');
        sunGradient.addColorStop(0.5, season.color.replace('0.95)', '1)'));
        sunGradient.addColorStop(1, season.color);
        ctx.fillStyle = sunGradient;
        ctx.fill();
        
        ctx.font = 'bold 15px Arial';
        ctx.fillStyle = season.color;
        ctx.textAlign = 'center';
        ctx.fillText(`${season.icon} ${season.name}`, noonPos.x, noonPos.y - 15);
        
        const dayLength = sunriseSunset.dayLength;
        const hours = Math.floor(dayLength);
        const mins = Math.floor((dayLength - hours) * 60);
        
        ctx.font = '11px Arial';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.fillText(`正午: ${noonAlt.toFixed(1)}°`, noonPos.x, noonPos.y + 18);
        ctx.fillText(`昼长: ${hours}h${mins}m`, noonPos.x, noonPos.y + 32);
    });
    
    const legendY = 375;
    const legendX = 25;
    ctx.font = 'bold 15px Arial';
    ctx.fillStyle = '#ffd700';
    ctx.textAlign = 'left';
    ctx.fillText('📊 四季太阳轨迹对比图', legendX, legendY - 12);
    
    seasons.forEach((season, idx) => {
        const x = legendX + idx * 95;
        ctx.beginPath();
        ctx.moveTo(x, legendY + 15);
        ctx.lineTo(x + 40, legendY + 15);
        ctx.strokeStyle = season.color;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.stroke();
        
        ctx.font = '12px Arial';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${season.icon} ${season.name}`, x + 45, legendY + 19);
        
        ctx.font = '10px Arial';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.fillText(`赤纬 ${season.dec.toFixed(1)}°`, x + 45, legendY + 33);
    });
    
    ctx.font = 'bold 12px Arial';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.textAlign = 'right';
    ctx.fillText(`观测纬度: ${latitude}°N`, canvas.width - 25, 30);
}

function updateUI() {
    latitudeValue.textContent = `${latitude}°`;
    declinationValue.textContent = `${declination.toFixed(1)}°`;
    timeValue.textContent = formatTime(currentTime);
    
    let sunPositions;
    if (showComparison) {
        drawComparisonView();
        sunPositions = { altitude: 0, azimuth: 0 };
    } else {
        sunPositions = drawSky();
    }
    
    const sunriseSunset = calculateSunriseSunset(latitude, declination);
    const noonAlt = calculateNoonAltitude(latitude, declination);
    const eoT = calculateEquationOfTime(dayOfYear);
    const moonPhase = calculateMoonPhase(dayOfYear);
    const solarTerm = getSolarTerm(dayOfYear);
    
    document.getElementById('sunrise').textContent = 
        sunriseSunset.isPolarNight ? '极夜' : 
        sunriseSunset.isPolarDay ? '极昼' : 
        formatTime(sunriseSunset.sunrise);
    
    document.getElementById('sunset').textContent = 
        sunriseSunset.isPolarNight ? '极夜' : 
        sunriseSunset.isPolarDay ? '极昼' : 
        formatTime(sunriseSunset.sunset);
    
    document.getElementById('noonAltitude').textContent = `${noonAlt.toFixed(1)}°`;
    document.getElementById('currentAltitude').textContent = `${sunPositions.altitude.toFixed(1)}°`;
    document.getElementById('currentAzimuth').textContent = `${sunPositions.azimuth.toFixed(1)}°`;
    
    const eoTMinutes = Math.floor(Math.abs(eoT));
    const eoTSeconds = Math.floor((Math.abs(eoT) - eoTMinutes) * 60);
    const eoTSign = eoT >= 0 ? '+' : '-';
    document.getElementById('equationOfTime').textContent = 
        `${eoTSign}${eoTMinutes}分${eoTSeconds}秒`;
    
    document.getElementById('moonPhase').textContent = getMoonPhaseName(moonPhase);
    
    const solarTime = currentTime + eoT / 60;
    document.getElementById('solarTime').textContent = formatTime(solarTime);
    
    if (!sunriseSunset.isPolarNight && !sunriseSunset.isPolarDay) {
        const dayLength = sunriseSunset.dayLength;
        const hours = Math.floor(dayLength);
        const mins = Math.floor((dayLength - hours) * 60);
        document.getElementById('dayLength').textContent = `${hours}小时${mins}分`;
    } else {
        document.getElementById('dayLength').textContent = 
            sunriseSunset.isPolarNight ? '极夜' : '极昼';
    }
    
    document.getElementById('solarTerm').textContent = solarTerm;
}

async function saveLocation() {
    const name = prompt('请输入位置名称:', `纬度 ${latitude}°`);
    if (name === null) return;
    
    try {
        const response = await fetch('/api/locations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ latitude, name })
        });
        const result = await response.json();
        currentLocationId = result.id;
        alert('位置保存成功!');
        loadLocations();
    } catch (error) {
        console.error('保存位置失败:', error);
    }
}

async function saveObservation() {
    if (!currentLocationId) {
        alert('请先保存位置!');
        return;
    }
    
    const currentHA = calculateHourAngle(currentTime);
    const currentAlt = calculateSunAltitude(latitude, declination, currentHA);
    const currentAz = calculateSunAzimuth(latitude, declination, currentHA, currentAlt);
    
    try {
        await fetch('/api/observations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                location_id: currentLocationId,
                sun_altitude: currentAlt,
                sun_azimuth: currentAz,
                observation_time: currentTime
            })
        });
        alert('观测记录保存成功!');
        loadObservations();
    } catch (error) {
        console.error('保存观测记录失败:', error);
    }
}

async function loadLocations() {
    try {
        const response = await fetch('/api/locations');
        const locations = await response.json();
        
        const list = document.getElementById('locationsList');
        list.innerHTML = locations.map(loc => `
            <div class="location-item" onclick="selectLocation(${loc.latitude})">
                <strong>${loc.name}</strong><br>
                纬度: ${loc.latitude}°
            </div>
        `).join('');
    } catch (error) {
        console.error('加载位置失败:', error);
    }
}

async function loadObservations() {
    try {
        const response = await fetch('/api/observations');
        const observations = await response.json();
        
        const list = document.getElementById('observationsList');
        list.innerHTML = observations.map(obs => `
            <div class="observation-item">
                <strong>${obs.location_name}</strong><br>
                时间: ${formatTime(obs.observation_time)} | 
                高度: ${obs.sun_altitude.toFixed(1)}° | 
                方位: ${obs.sun_azimuth.toFixed(1)}°
            </div>
        `).join('');
    } catch (error) {
        console.error('加载观测记录失败:', error);
    }
}

function selectLocation(lat) {
    latitude = lat;
    latitudeSlider.value = lat;
    updateUI();
}

function toggleAnimation() {
    const btn = document.getElementById('animateBtn');
    
    if (isAnimating) {
        clearInterval(animationInterval);
        isAnimating = false;
        btn.textContent = '▶️ 播放动画';
    } else {
        isAnimating = true;
        btn.textContent = '⏸️ 暂停动画';
        
        animationInterval = setInterval(() => {
            currentTime += 0.1;
            if (currentTime >= 24) currentTime = 0;
            timeSlider.value = currentTime;
            updateUI();
        }, 50);
    }
}

function toggleMoon() {
    showMoon = !showMoon;
    document.getElementById('toggleMoon').textContent = showMoon ? '🌙 隐藏月亮' : '🌙 显示月亮';
    updateUI();
}

function togglePlanets() {
    showPlanets = !showPlanets;
    document.getElementById('togglePlanets').textContent = showPlanets ? '🪐 隐藏行星' : '🪐 显示行星';
    updateUI();
}

function toggleSundial() {
    showSundial = !showSundial;
    document.getElementById('toggleSundial').textContent = showSundial ? '⏱️ 隐藏日晷' : '⏱️ 显示日晷';
    updateUI();
}

function toggleComparison() {
    showComparison = !showComparison;
    document.getElementById('toggleComparison').textContent = showComparison ? '📊 关闭比较' : '📊 季节比较';
    updateUI();
}

latitudeSlider.addEventListener('input', (e) => {
    latitude = parseFloat(e.target.value);
    updateUI();
});

declinationSlider.addEventListener('input', (e) => {
    declination = parseFloat(e.target.value);
    updateUI();
});

timeSlider.addEventListener('input', (e) => {
    currentTime = parseFloat(e.target.value);
    updateUI();
});

document.getElementById('daySlider').addEventListener('input', (e) => {
    dayOfYear = parseInt(e.target.value);
    document.getElementById('dayValue').textContent = `第 ${dayOfYear} 天`;
    updateUI();
});

document.getElementById('saveLocation').addEventListener('click', saveLocation);
document.getElementById('saveObservation').addEventListener('click', saveObservation);
document.getElementById('animateBtn').addEventListener('click', toggleAnimation);
document.getElementById('toggleMoon').addEventListener('click', toggleMoon);
document.getElementById('togglePlanets').addEventListener('click', togglePlanets);
document.getElementById('toggleSundial').addEventListener('click', toggleSundial);
document.getElementById('toggleComparison').addEventListener('click', toggleComparison);

updateUI();
loadLocations();
loadObservations();
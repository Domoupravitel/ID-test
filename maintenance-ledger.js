// Immutable request retained across explicit retry/reload. Storage is never financial authority.
const maintenancePending_ = new Map();
function maintenancePendingKey_(route) { return 'maintenanceDistributionV1_'+route; }
function maintenancePendingFor_(route) {
    if(!maintenancePending_.has(route)){
        const raw=sessionStorage.getItem(maintenancePendingKey_(route));
        if(raw){const request=JSON.parse(raw);if(!request||request.source!=='maintenance'||typeof request.requestId!=='string')throw Error('Невалидна запазена заявка.');
            maintenancePending_.set(route,{raw,request,inFlight:false});}
    }
    return maintenancePending_.get(route)||null;
}
function maintenanceRenderPending_() {
    const pending=maintenancePendingFor_(currentRouteKey);
    if(pending){
        const r=pending.request;for(const [id,value]of [['v2DistPeriod',r.period],['v2DistCategory','maintenance'],['v2DistAmount',(r.amountCents/100).toFixed(2)],['v2DistNote',r.note]]){const n=document.getElementById(id);if(n)n.value=value;}
        document.querySelectorAll('#v2DistApts input').forEach(n=>n.checked=r.apartments.includes(normalizeFinancialApartmentId_(n.value)));
        document.querySelectorAll('input[name="v2DistType"]').forEach(n=>n.checked=n.value===r.type);
    }
    for(const id of ['v2DistPeriod','v2DistCategory','v2DistAmount','v2DistNote']){const n=document.getElementById(id);if(n)n.disabled=!!pending;}
    document.querySelectorAll('#v2DistApts input, input[name="v2DistType"]').forEach(n=>n.disabled=!!pending);
    const button=document.getElementById('v2SubmitDistBtn');if(button){button.disabled=!!pending?.inFlight;button.textContent=pending?'Продължи същото разпределение':'🧮 Разпредели сумата';}
}
function maintenanceDisplay_(result,target) {
    if(!result||result.success!==true||result.source!=='maintenance'||!['openingCents','collectedCents','usedCents','availableCents'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0)||
        result.availableCents!==result.openingCents+result.collectedCents-result.usedCents)throw Error('Непотвърдена наличност.');
    const cur = (window.currentEntranceData && window.currentEntranceData.currency) || (typeof currentEntranceData !== 'undefined' && currentEntranceData && currentEntranceData.currency) || (typeof currentRouteKey !== 'undefined' && sessionStorage.getItem("currency_" + currentRouteKey)) || 'EUR';
    const availText = (result.availableCents/100).toFixed(2) + ' ' + cur;
    const balanceElem = document.getElementById('dash-maintenance-balance');
    if (balanceElem) balanceElem.textContent = availText;
    if(target)target.textContent='Събрани: '+(result.collectedCents/100).toFixed(2)+' '+cur+' · Използвани / Разпределени: '+(result.usedCents/100).toFixed(2)+
        ' '+cur+' · Налични: '+(result.availableCents/100).toFixed(2)+' '+cur+(result.openingCents?' · Начално салдо: '+(result.openingCents/100).toFixed(2)+' '+cur:'');
}
async function maintenanceReadBalance_(context) {
    const pin=sessionStorage.getItem('adminAuth_'+context.routeKey) || "";
    const result=await apiCall('getMaintenanceBalanceV1',{routeKey:context.routeKey,pin},context);assertFinancialOperationContextCurrent(context);
    if(result?.error==='MAINTENANCE_OPENING_REQUIRED')throw Error('Началното салдо на източника още не е потвърдено.');
    maintenanceDisplay_(result,null);return result;
}
async function maintenanceRefreshSummary_() {
    const context=captureFinancialOperationContext(),target=document.getElementById('maintenanceSourceSummary');
    if(!target)return;
    const card=document.getElementById('dash-maintenance-balance');if(card)card.textContent='—';
    const flag=(typeof window!=='undefined'&&window._projFlags&&window._projFlags.FIN_MAINTENANCE_BALANCE)||'OFF';
    if((flag==='ON'||flag==='PARITY')&&typeof window.readFinancialManifestBundleV2_==='function'){
        try{
            const bundle=await window.readFinancialManifestBundleV2_(context.routeKey,{dashboard:true,requireCurrent:flag==='ON'});
            if(!isFinancialOperationContextCurrent(context))return;
            const mb=bundle&&bundle.maintenanceBalance;
            if(mb&&mb.active===true&&Number.isSafeInteger(mb.availableCents)){
                const synth=Object.assign({success:true,source:'maintenance'},mb);
                if(flag==='ON'){
                    maintenanceDisplay_(synth,target);maintenanceRenderPending_();return;
                }
                // PARITY mode: compare against live GAS before displaying
                const live=await maintenanceReadBalance_(context);
                const exact=live&&live.openingCents===mb.openingCents&&live.collectedCents===mb.collectedCents&&live.usedCents===mb.usedCents&&live.availableCents===mb.availableCents;
                if(Array.isArray(window._finMatParityLog_))window._finMatParityLog_.push({model:'MAINTENANCE_BALANCE_V1',exact,liveCents:live?.availableCents,matCents:mb.availableCents});
                maintenanceDisplay_(exact?synth:live,target);maintenanceRenderPending_();return;
            }
            if(mb&&mb.active===false&&flag==='ON'){
                target.textContent='Наличността не е потвърдена.';maintenanceRenderPending_();return;
            }
        }catch(e){if(flag==='ON'&&isFinancialOperationContextCurrent(context)){target.textContent='Поддръжка: наличността не е потвърдена.';return;}}
        if(flag==='ON'){if(isFinancialOperationContextCurrent(context))target.textContent='Поддръжка: наличността не е потвърдена.';return;}
    }
    target.textContent='Наличността не е потвърдена.';
    try{const result=await maintenanceReadBalance_(context);maintenanceDisplay_(result,target);maintenanceRenderPending_();}
    catch(error){if(isFinancialOperationContextCurrent(context))target.textContent='Поддръжка: наличността не е потвърдена.';}
}
async function maintenanceUpdateAvailable_() {
    if(document.getElementById('v2DistCategory').value!=='maintenance')return false;
    const context=captureFinancialOperationContext(),target=document.getElementById('lbl-v2DistAmount');
    const submitBtn=document.getElementById('v2SubmitDistBtn')||document.getElementById('v2DistSubmitBtn');
    const balance=document.getElementById('v2DistTypeBalanceLabel'),note=document.getElementById('v2DistCreditNote');
    if(balance)balance.style.display='';if(note)note.style.display='none';
    const cur=(window.currentEntranceData&&window.currentEntranceData.currency)||(typeof currentRouteKey!=='undefined'&&sessionStorage.getItem('currency_'+currentRouteKey))||'EUR';
    // AF-02: Strictly READ-ONLY materialized balance — ZERO GAS recomputation or maintenanceSync on open!
    try{
        let mb=null,isCurrent=false;
        const snap=typeof window!=='undefined'?window._v2DistSnapshot:null;
        if(snap&&snap.routeKey===context.routeKey&&snap.isCurrent&&snap.maintenanceBalance){
            mb=snap.maintenanceBalance;isCurrent=true;
        }else if(typeof window!=='undefined'&&typeof window.readFinancialManifestBundleV2_==='function'){
            if(target)target.textContent='Сума за разпределяне — зареждане на потвърдената наличност…';
            const bundle=await window.readFinancialManifestBundleV2_(context.routeKey,{dashboard:true,externalSummary:false,externalRows:false});
            if(!isFinancialOperationContextCurrent(context))return true;
            const m=bundle&&bundle.manifest;
            isCurrent=Boolean(bundle&&m&&m.freshnessStatus==='CURRENT'&&Number(m.publishedMutationGeneration)===Number(m.latestMutationGeneration)&&Number(m.publishedFinancialEpoch)===Number(m.latestAuthoritativeEpoch));
            mb=(bundle&&bundle.maintenanceBalance)||(bundle&&bundle.dashboard&&bundle.dashboard.maintenanceBalance)||null;
        }
        if(document.getElementById('v2DistCategory').value!=='maintenance')return true;
        if(isCurrent&&mb&&mb.active===true&&Number.isSafeInteger(mb.availableCents)&&mb.availableCents>=0){
            if(target)target.textContent='Сума за разпределяне (Налични: '+(mb.availableCents/100).toFixed(2)+' '+cur+')';
            if(submitBtn)submitBtn.disabled=false;
        }else{
            if(target)target.textContent='Сума за разпределяне (Налични: непотвърдени — разпределянето е блокирано)';
            if(submitBtn)submitBtn.disabled=true;
        }
    }catch(error){
        if(isFinancialOperationContextCurrent(context)&&document.getElementById('v2DistCategory').value==='maintenance'){
            if(target)target.textContent='Сума за разпределяне (Налични: непотвърдени — разпределянето е блокирано)';
            if(submitBtn)submitBtn.disabled=true;
        }
    }
    maintenanceRenderPending_();
    if(submitBtn&&target&&target.textContent.indexOf('непотвърдени')!==-1)submitBtn.disabled=true;
    return true;
}
async function submitMaintenanceDistributionIfSelected_() {
    const context=captureFinancialOperationContext();let pending=maintenancePendingFor_(context.routeKey);
    if(!pending&&document.getElementById('v2DistCategory').value!=='maintenance')return false;
    if(pending?.inFlight)return true;
    try{
        if(!pending){
            const text=document.getElementById('v2DistAmount').value;
            if(typeof text==='string'&&text.includes(','))throw Error('Използвайте точка (.) за десетични стойности.');
            if(typeof text!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(text))throw Error('Въведете положителна сума с до два десетични знака.');
            const parts=text.split('.'),amountCents=Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'));
            if(!Number.isSafeInteger(amountCents)||amountCents<=0)throw Error('Невалидна сума.');
            const apartments=Array.from(document.querySelectorAll('#v2DistApts input:checked')).map(n=>normalizeFinancialApartmentId_(n.value));
            if(!apartments.length||new Set(apartments).size!==apartments.length)throw Error('Изберете различни апартаменти.');
            const request={contractVersion:1,requestId:newManualExpenseRequestId_(),source:'maintenance',period:document.getElementById('v2DistPeriod').value,
                amountCents,type:document.querySelector('input[name="v2DistType"]:checked')?.value||'cash',apartments,note:document.getElementById('v2DistNote').value};
            const raw=JSON.stringify(request);sessionStorage.setItem(maintenancePendingKey_(context.routeKey),raw);
            pending={raw,request,inFlight:false};maintenancePending_.set(context.routeKey,pending);
        }
        pending.inFlight=true;maintenanceRenderPending_();
        const result=await apiCall('distributeMaintenanceV1',{routeKey:context.routeKey,pin:sessionStorage.getItem('adminAuth_'+context.routeKey),request:pending.raw},context);
        assertFinancialOperationContextCurrent(context);
        if(!result||result.success!==true||!['APPLIED','APPLIED_REPLAY'].includes(result.status)||result.routeKey!==context.routeKey||result.source!=='maintenance'||result.requestId!==pending.request.requestId||result.amountCents!==pending.request.amountCents||typeof result.distributionId!=='string'||!/^[0-9a-f]{64}$/.test(result.distributionId)){
            // BEGIN MAINTENANCE REMEDIATION_MANUAL_REVIEW
            if(result?.error==='MAINTENANCE_PREPARED_AUTHORITY_DRIFT')throw Error('Подготвеното разпределение изисква ръчна проверка. Запазете заявката и не въвеждайте ново разпределение.');
            // END MAINTENANCE REMEDIATION_MANUAL_REVIEW
            if(result?.rejectedBeforeCommit===true&&['MAINTENANCE_INSUFFICIENT','MAINTENANCE_PERIOD','MAINTENANCE_PRECISION','MAINTENANCE_OVERPAYMENT'].includes(result.error)){
                sessionStorage.removeItem(maintenancePendingKey_(context.routeKey));maintenancePending_.delete(context.routeKey);
                if(result.error!=='MAINTENANCE_INSUFFICIENT')throw Error('Няма запис по тази заявка. Проверете текущия период, задълженията и точните центови дялове.');
            }
            throw Error(result?.error==='MAINTENANCE_INSUFFICIENT'?'Недостатъчна наличност. Разпределението не е потвърдено.':'Разпределението не е потвърдено. Продължете само със същата заявка.');
        }
        maintenanceDisplay_(Object.assign({success:true},result.balance),null);
        sessionStorage.removeItem(maintenancePendingKey_(context.routeKey));maintenancePending_.delete(context.routeKey);
        showToast('Разпределението е потвърдено.','success');
        if(typeof window!=='undefined'&&typeof window.invalidateV2DistMaterializedCache_==='function')window.invalidateV2DistMaterializedCache_();
        await maintenanceRefreshSummary_();
        if(typeof window!=='undefined'&&typeof window.updateV2DistAvailableSum==='function')await window.updateV2DistAvailableSum({forceRefresh:true});
        else await maintenanceUpdateAvailable_();
        if(typeof loadDistributionsV2==='function')await loadDistributionsV2(context);
    }catch(error){if(isFinancialOperationContextCurrent(context))showToast(error.message,'error');}
    finally{if(pending)pending.inFlight=false;if(isFinancialOperationContextCurrent(context))maintenanceRenderPending_();}
    return true;
}

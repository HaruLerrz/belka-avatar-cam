;(() => {
  // Append ONLY to the hash-guarded owned baseline copy. No payload values are logged.
  function phase(name, original) {
    return async function(...args) {
      const emit = (event, outcome) => process.stdout.write('BELKA_BENCH ' + JSON.stringify({kind:'belka-startup-observer-v1',event,ms:Number((process.uptime()*1000).toFixed(3)),...(outcome === undefined ? {} : {outcome})}) + '\n');
      emit(name + '-start');
      try {const value = await Reflect.apply(original,this,args);emit(name + '-end',1);return value;}
      catch (error) {emit(name + '-end',0);throw error;}
    };
  }
  restoreAvatar = phase('restore-avatar',restoreAvatar);
  ensureActiveFamily = phase('expression-family',ensureActiveFamily);
  initializeAcceleration = phase('acceleration',initializeAcceleration);
})();

// This declaration is hoisted above the original top-level storage call.
// The guarded staging instrumenter renames exactly one original declaration.
function configurePlatformStorage(...args) {
  const emit=(event,outcome)=>process.stdout.write('BELKA_BENCH '+JSON.stringify({kind:'belka-startup-observer-v1',event,ms:Number((process.uptime()*1000).toFixed(3)),...(outcome===undefined?{}:{outcome})})+'\n');
  emit('storage-check-start');
  try {const value=Reflect.apply(__belkaBenchOriginalStorage,this,args);emit('storage-check-end',1);return value;}
  catch(error){emit('storage-check-end',0);throw error;}
}

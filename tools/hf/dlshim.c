// Stands in for the shared-library loader ITURHFProp uses on Linux: every
// library is linked into one WebAssembly module, so "loading" one just hands
// back the functions by name. The ITU sources are compiled unchanged.
#include <stddef.h>
#include <string.h>
#include <stdio.h>

extern const char *P533Version(void);
extern const char *P533CompileTime(void);
extern int P533(void *);
extern int AllocatePathMemory(void *);
extern int FreePathMemory(void *);
extern int InputDump(void *);
extern double Bearing();
extern int ReadType11();
extern int ReadType13();
extern int ReadType14();
extern void IsotropicPattern();
extern int ReadIonParametersBin();
extern int ReadIonParametersTxt();
extern int ReadP1239();
extern int ReadFamDud();
extern const char *P372Version(void);
extern const char *P372CompileTime(void);
extern int Noise();
extern int AllocateNoiseMemory();
extern int FreeNoiseMemory();
extern int InitializeNoise();

static int handle;

void *shim_dlopen(const char *name, int flags) {
  (void)name; (void)flags;
  return &handle;
}

void *shim_dlsym(void *h, const char *sym) {
  (void)h;
  static const struct { const char *name; void *fn; } table[] = {
    {"P533Version", (void *)P533Version},
    {"P533CompileTime", (void *)P533CompileTime},
    {"P533", (void *)P533},
    {"AllocatePathMemory", (void *)AllocatePathMemory},
    {"FreePathMemory", (void *)FreePathMemory},
    {"InputDump", (void *)InputDump},
    {"Bearing", (void *)Bearing},
    {"ReadType11", (void *)ReadType11},
    {"ReadType13", (void *)ReadType13},
    {"ReadType14", (void *)ReadType14},
    {"IsotropicPattern", (void *)IsotropicPattern},
    {"ReadIonParametersBin", (void *)ReadIonParametersBin},
    {"ReadIonParametersTxt", (void *)ReadIonParametersTxt},
    {"ReadP1239", (void *)ReadP1239},
    {"ReadFamDud", (void *)ReadFamDud},
    {"P372Version", (void *)P372Version},
    {"P372CompileTime", (void *)P372CompileTime},
    {"Noise", (void *)Noise},
    {"AllocateNoiseMemory", (void *)AllocateNoiseMemory},
    {"FreeNoiseMemory", (void *)FreeNoiseMemory},
    {"InitializeNoise", (void *)InitializeNoise},
  };
  for (size_t i = 0; i < sizeof table / sizeof table[0]; i++)
    if (strcmp(table[i].name, sym) == 0) return table[i].fn;
  fprintf(stderr, "dlshim: no function %s\n", sym);
  return NULL;
}

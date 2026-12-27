#include "peakstride.h"
#include <assert.h>
#include <stdio.h>

int main(void) {
    int16_t pcm[] = {-32768, 2, 32767, 3, -1, 4};
    int64_t peaks[16], coarse[8];
    assert(ps_envelope(pcm, 6, 2, 2, peaks, 16) == 2);
    assert(peaks[0] == -32768 && peaks[1] == 32767);
    assert(ps_reduce(peaks, 16, 2, 2, coarse, 8) == 1);
    assert(coarse[2] == 2147418114LL && coarse[3] == 3);
    assert(coarse[4] == 2 && coarse[5] == 4 && coarse[6] == 29);
    puts("Peakstride C ABI passed");
    return 0;
}

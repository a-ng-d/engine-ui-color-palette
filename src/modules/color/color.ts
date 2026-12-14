import { Hsluv } from 'hsluv'
import chroma from 'chroma-js'
import { ColorFormat } from '@tps/model.types'
import {
  AlgorithmVersionConfiguration,
  VisionSimulationModeConfiguration,
} from '@tps/configuration.types'
import { Channel, ChannelWithAlpha, HexModel } from '@tps/color.types'

const achromatopsia = [
  [0.2126, 0.7152, 0.0722],
  [0.2126, 0.7152, 0.0722],
  [0.2126, 0.7152, 0.0722],
]

const colorBlindMatrices = {
  PROTANOPIA: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  PROTANOMALY: [
    [0.38545, 0.769005, -0.154455],
    [0.100526, 0.829802, 0.069673],
    [-0.007442, -0.02219, 1.029632],
  ],
  DEUTERANOPIA: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  DEUTERANOMALY: [
    [0.498864, 0.674741, -0.173604],
    [0.205199, 0.754872, 0.039929],
    [-0.011131, 0.030969, 0.980162],
  ],
  TRITANOPIA: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
  TRITANOMALY: [
    [1.104996, -0.046633, -0.058363],
    [-0.032137, 0.971635, 0.060503],
    [0.001336, 0.317922, 0.680742],
  ],
  ACHROMATOPSIA: achromatopsia,
  ACHROMATOMALY: achromatopsia.map((row, i) =>
    row.map((value, j) => 0.6 * value + (i === j ? 0.4 : 0))
  ),
}

const decodeSrgb = (channel: number): number => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

const encodeSrgb = (channel: number): number => {
  const c = Math.min(1, Math.max(0, channel))
  const encoded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  return Math.round(encoded * 255)
}

const applyColorMatrix = (color: Channel, matrix: number[][]): Channel => {
  const linear = color.map(decodeSrgb)

  return matrix.map((row) =>
    encodeSrgb(row.reduce((sum, m, i) => sum + m * linear[i], 0))
  ) as Channel
}

const rgbToCmyk = (
  r: number,
  g: number,
  b: number
): [number, number, number, number] => {
  const r1 = r / 255,
    g1 = g / 255,
    b1 = b / 255
  const k = 1 - Math.max(r1, g1, b1)

  if (k === 1) return [0, 0, 0, 1]

  return [
    (1 - r1 - k) / (1 - k),
    (1 - g1 - k) / (1 - k),
    (1 - b1 - k) / (1 - k),
    k,
  ]
}

const cmykToRgb = (c: number, m: number, y: number, k: number): Channel => [
  Math.round(255 * (1 - c) * (1 - k)),
  Math.round(255 * (1 - m) * (1 - k)),
  Math.round(255 * (1 - y) * (1 - k)),
]

export default class Color {
  private render: 'HEX' | 'RGB'
  private sourceColor: Channel
  private lightness: number
  private alpha: number
  private hueShifting: number
  private chromaShifting: number
  private algorithmVersion: AlgorithmVersionConfiguration
  private visionSimulationMode: VisionSimulationModeConfiguration

  constructor({
    render = 'HEX',
    sourceColor = [0, 0, 0],
    lightness = parseFloat((chroma(sourceColor).luminance() * 100).toFixed(1)),
    alpha = 1,
    hueShifting = 0,
    chromaShifting = 100,
    algorithmVersion = 'v3',
    visionSimulationMode = 'NONE',
  }: {
    render?: 'HEX' | 'RGB'
    sourceColor?: Channel
    lightness?: number
    alpha?: number
    hueShifting?: number
    chromaShifting?: number
    algorithmVersion?: AlgorithmVersionConfiguration
    visionSimulationMode?: VisionSimulationModeConfiguration
  }) {
    this.render = render
    this.sourceColor = sourceColor
    this.lightness = lightness
    this.alpha = alpha
    this.hueShifting = hueShifting
    this.chromaShifting = chromaShifting
    this.algorithmVersion = algorithmVersion
    this.visionSimulationMode = visionSimulationMode
  }

  adjustHue = (hue: number): number => {
    if (hue + this.hueShifting < 0) return hue + this.hueShifting + 360
    if (hue + this.hueShifting > 360) return hue + this.hueShifting - 360

    return hue + this.hueShifting
  }

  adjustChroma = (chroma: number): number => {
    if (this.algorithmVersion === 'v1') return chroma
    if (this.algorithmVersion === 'v2')
      return Math.sin((this.lightness / 100) * Math.PI) * chroma
    if (this.algorithmVersion === 'v3') {
      const lightnessFactor = this.lightness / 100
      const sinComponent = Math.sin(lightnessFactor * Math.PI)
      const tanhComponent = Math.tanh(lightnessFactor * Math.PI)
      const weightedComponent = sinComponent * 0.5 + tanhComponent * 0.5
      const smoothedComponent = Math.pow(weightedComponent, 0.5)

      return smoothedComponent * chroma
    }

    return chroma
  }

  setColor = (): ColorFormat<typeof this.render> => {
    if (this.render === 'HEX')
      return this.simulateColorBlindHex(this.sourceColor)

    return this.simulateColorBlindRgb(this.sourceColor)
  }

  setColorWithAlpha = (): ColorFormat<typeof this.render> => {
    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(this.sourceColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(this.sourceColor), this.alpha]
  }

  lch = (): ColorFormat<typeof this.render> => {
    const lch = chroma(this.sourceColor).lch(),
      newColor = chroma
        .lch(
          this.lightness,
          this.adjustChroma(lch[1] * (this.chromaShifting / 100)),
          this.adjustHue(lch[2])
        )
        .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  lcha = (): ColorFormat<typeof this.render> => {
    const lch = chroma(this.sourceColor).lch(),
      newColor = chroma
        .lch(
          lch[0],
          this.adjustChroma(lch[1] * (this.chromaShifting / 100)),
          this.adjustHue(lch[2])
        )
        .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  oklch = (): ColorFormat<typeof this.render> => {
    const oklch = chroma(this.sourceColor).oklch(),
      newColor = chroma
        .oklch(
          this.lightness / 100,
          this.adjustChroma(oklch[1] * (this.chromaShifting / 100)),
          this.adjustHue(oklch[2])
        )
        .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  oklcha = (): ColorFormat<typeof this.render> => {
    const oklch = chroma(this.sourceColor).oklch(),
      newColor = chroma
        .oklch(
          oklch[0],
          this.adjustChroma(oklch[1] * (this.chromaShifting / 100)),
          this.adjustHue(oklch[2])
        )
        .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  lab = (): ColorFormat<typeof this.render> => {
    const labA = chroma(this.sourceColor).get('lab.a'),
      labB = chroma(this.sourceColor).get('lab.b'),
      chr = Math.sqrt(labA ** 2 + labB ** 2) * (this.chromaShifting / 100)
    let h = Math.atan(labB / labA) + this.hueShifting * (Math.PI / 180)

    if (h > Math.PI) h = Math.PI
    else if (h < -Math.PI) h = Math.PI

    let newLabA = chr * Math.cos(h),
      newLabB = chr * Math.sin(h)

    if (Math.sign(labA) === -1 && Math.sign(labB) === 1) {
      newLabA *= -1
      newLabB *= -1
    }
    if (Math.sign(labA) === -1 && Math.sign(labB) === -1) {
      newLabA *= -1
      newLabB *= -1
    }

    const newColor = chroma
      .lab(
        this.lightness,
        this.adjustChroma(newLabA),
        this.adjustChroma(newLabB)
      )
      .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  laba = (): ColorFormat<typeof this.render> => {
    const labA = chroma(this.sourceColor).get('lab.a'),
      labB = chroma(this.sourceColor).get('lab.b'),
      labL = chroma(this.sourceColor).get('lab.l'),
      chr = Math.sqrt(labA ** 2 + labB ** 2) * (this.chromaShifting / 100)
    let h = Math.atan(labB / labA) + this.hueShifting * (Math.PI / 180)

    if (h > Math.PI) h = Math.PI
    else if (h < -Math.PI) h = Math.PI

    let newLabA = chr * Math.cos(h),
      newLabB = chr * Math.sin(h)

    if (Math.sign(labA) === -1 && Math.sign(labB) === 1) {
      newLabA *= -1
      newLabB *= -1
    }
    if (Math.sign(labA) === -1 && Math.sign(labB) === -1) {
      newLabA *= -1
      newLabB *= -1
    }

    const newColor = chroma
      .lab(labL, this.adjustChroma(newLabA), this.adjustChroma(newLabB))
      .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  oklab = (): ColorFormat<typeof this.render> => {
    const labA = chroma(this.sourceColor).get('oklab.a'),
      labB = chroma(this.sourceColor).get('oklab.b'),
      chr = Math.sqrt(labA ** 2 + labB ** 2) * (this.chromaShifting / 100)
    let h = Math.atan(labB / labA) + this.hueShifting * (Math.PI / 180)

    if (h > Math.PI) h = Math.PI
    else if (h < -Math.PI) h = Math.PI

    let newLabA = chr * Math.cos(h),
      newLabB = chr * Math.sin(h)

    if (Math.sign(labA) === -1 && Math.sign(labB) === 1) {
      newLabA *= -1
      newLabB *= -1
    }
    if (Math.sign(labA) === -1 && Math.sign(labB) === -1) {
      newLabA *= -1
      newLabB *= -1
    }

    if (Number.isNaN(newLabA)) newLabA = 0
    if (Number.isNaN(newLabB)) newLabB = 0

    const newColor = chroma
      .oklab(
        this.lightness / 100,
        this.adjustChroma(newLabA),
        this.adjustChroma(newLabB)
      )
      .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  oklaba = (): ColorFormat<typeof this.render> => {
    const labA = chroma(this.sourceColor).get('oklab.a'),
      labB = chroma(this.sourceColor).get('oklab.b'),
      labL = chroma(this.sourceColor).get('oklab.l'),
      chr = Math.sqrt(labA ** 2 + labB ** 2) * (this.chromaShifting / 100)
    let h = Math.atan(labB / labA) + this.hueShifting * (Math.PI / 180)

    if (h > Math.PI) h = Math.PI
    else if (h < -Math.PI) h = Math.PI

    let newLabA = chr * Math.cos(h),
      newLabB = chr * Math.sin(h)

    if (Math.sign(labA) === -1 && Math.sign(labB) === 1) {
      newLabA *= -1
      newLabB *= -1
    }
    if (Math.sign(labA) === -1 && Math.sign(labB) === -1) {
      newLabA *= -1
      newLabB *= -1
    }

    if (Number.isNaN(newLabA)) newLabA = 0
    if (Number.isNaN(newLabB)) newLabB = 0

    const newColor = chroma
      .oklab(labL, this.adjustChroma(newLabA), this.adjustChroma(newLabB))
      .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  hsl = (): ColorFormat<typeof this.render> => {
    const hsl = chroma(this.sourceColor).hsl(),
      newColor = chroma
        .hsl(
          this.adjustHue(hsl[0]),
          this.adjustChroma(hsl[1] * (this.chromaShifting / 100)),
          this.lightness / 100
        )
        .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  hsla = (): ColorFormat<typeof this.render> => {
    const hsl = chroma(this.sourceColor).hsl(),
      newColor = chroma
        .hsl(
          this.adjustHue(hsl[0]),
          this.adjustChroma(hsl[1] * (this.chromaShifting / 100)),
          hsl[2]
        )
        .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  hsluv = (): ColorFormat<typeof this.render> => {
    const hsluv = new Hsluv()

    hsluv.rgb_r = this.sourceColor[0] / 255
    hsluv.rgb_g = this.sourceColor[1] / 255
    hsluv.rgb_b = this.sourceColor[2] / 255

    hsluv.rgbToHsluv()

    hsluv.hsluv_l = this.lightness
    hsluv.hsluv_s = this.adjustChroma(
      hsluv.hsluv_s * (this.chromaShifting / 100)
    )
    hsluv.hsluv_h = this.adjustHue(hsluv.hsluv_h)

    if (Number.isNaN(hsluv.hsluv_s)) hsluv.hsluv_s = 0
    if (Number.isNaN(hsluv.hsluv_h)) hsluv.hsluv_h = 0

    hsluv.hsluvToRgb()

    const newColor: Channel = [
      hsluv.rgb_r * 255,
      hsluv.rgb_g * 255,
      hsluv.rgb_b * 255,
    ]

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  hsluva = (): ColorFormat<typeof this.render> => {
    const hsluv = new Hsluv()

    hsluv.rgb_r = this.sourceColor[0] / 255
    hsluv.rgb_g = this.sourceColor[1] / 255
    hsluv.rgb_b = this.sourceColor[2] / 255

    hsluv.rgbToHsluv()

    hsluv.hsluv_s = this.adjustChroma(
      hsluv.hsluv_s * (this.chromaShifting / 100)
    )
    hsluv.hsluv_h = this.adjustHue(hsluv.hsluv_h)

    if (Number.isNaN(hsluv.hsluv_s)) hsluv.hsluv_s = 0
    if (Number.isNaN(hsluv.hsluv_h)) hsluv.hsluv_h = 0

    hsluv.hsluvToRgb()

    const newColor: Channel = [
      hsluv.rgb_r * 255,
      hsluv.rgb_g * 255,
      hsluv.rgb_b * 255,
    ]

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  hsv = (): ColorFormat<typeof this.render> => {
    const hsv = chroma(this.sourceColor).hsv(),
      newColor = chroma
        .hsv(
          this.adjustHue(Number.isNaN(hsv[0]) ? 0 : hsv[0]),
          this.adjustChroma(hsv[1] * (this.chromaShifting / 100)),
          this.lightness / 100
        )
        .rgb()

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  hsva = (): ColorFormat<typeof this.render> => {
    const hsv = chroma(this.sourceColor).hsv(),
      newColor = chroma
        .hsv(
          this.adjustHue(Number.isNaN(hsv[0]) ? 0 : hsv[0]),
          this.adjustChroma(hsv[1] * (this.chromaShifting / 100)),
          hsv[2]
        )
        .rgb()

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  cmyk = (): ColorFormat<typeof this.render> => {
    const hsl = chroma(this.sourceColor).hsl()
    const [r, g, b] = chroma
      .hsl(this.adjustHue(Number.isNaN(hsl[0]) ? 0 : hsl[0]), hsl[1], hsl[2])
      .rgb()

    const [c, m, y] = rgbToCmyk(r, g, b)
    const adjustedC = Math.min(
      1,
      Math.max(0, this.adjustChroma(c * (this.chromaShifting / 100)))
    )
    const adjustedM = Math.min(
      1,
      Math.max(0, this.adjustChroma(m * (this.chromaShifting / 100)))
    )
    const adjustedY = Math.min(
      1,
      Math.max(0, this.adjustChroma(y * (this.chromaShifting / 100)))
    )
    const adjustedK = Math.min(1, Math.max(0, 1 - this.lightness / 100))

    const newColor = cmykToRgb(adjustedC, adjustedM, adjustedY, adjustedK)

    if (this.render === 'HEX') return this.simulateColorBlindHex(newColor)

    return this.simulateColorBlindRgb(newColor)
  }

  cmyka = (): ColorFormat<typeof this.render> => {
    const hsl = chroma(this.sourceColor).hsl()
    const [r, g, b] = chroma
      .hsl(this.adjustHue(Number.isNaN(hsl[0]) ? 0 : hsl[0]), hsl[1], hsl[2])
      .rgb()

    const [c, m, y, k] = rgbToCmyk(r, g, b)
    const adjustedC = Math.min(
      1,
      Math.max(0, this.adjustChroma(c * (this.chromaShifting / 100)))
    )
    const adjustedM = Math.min(
      1,
      Math.max(0, this.adjustChroma(m * (this.chromaShifting / 100)))
    )
    const adjustedY = Math.min(
      1,
      Math.max(0, this.adjustChroma(y * (this.chromaShifting / 100)))
    )

    const newColor = cmykToRgb(adjustedC, adjustedM, adjustedY, k)

    if (this.render === 'HEX')
      return chroma
        .rgb(...this.simulateColorBlindRgb(newColor), this.alpha)
        .hex()

    return [...this.simulateColorBlindRgb(newColor), this.alpha]
  }

  getHsluv = (): Channel => {
    const hsluv = new Hsluv()
    hsluv.rgb_r = this.sourceColor[0] / 255
    hsluv.rgb_g = this.sourceColor[1] / 255
    hsluv.rgb_b = this.sourceColor[2] / 255
    hsluv.rgbToHsluv()

    return [hsluv.hsluv_h, hsluv.hsluv_s, hsluv.hsluv_l]
  }

  simulateColorBlindHex = (color: Channel): HexModel => {
    const actions: {
      [action: string]: () => void
    } = {
      NONE: () => chroma(color).hex(),
      PROTANOMALY: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.PROTANOMALY
        )
        return chroma(transformed).hex()
      },
      PROTANOPIA: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.PROTANOPIA
        )
        return chroma(transformed).hex()
      },
      DEUTERANOMALY: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.DEUTERANOMALY
        )
        return chroma(transformed).hex()
      },
      DEUTERANOPIA: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.DEUTERANOPIA
        )
        return chroma(transformed).hex()
      },
      TRITANOMALY: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.TRITANOMALY
        )
        return chroma(transformed).hex()
      },
      TRITANOPIA: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.TRITANOPIA
        )
        return chroma(transformed).hex()
      },
      ACHROMATOMALY: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.ACHROMATOMALY
        )
        return chroma(transformed).hex()
      },
      ACHROMATOPSIA: () => {
        const transformed = applyColorMatrix(
          color,
          colorBlindMatrices.ACHROMATOPSIA
        )
        return chroma(transformed).hex()
      },
    }

    const result = actions[this.visionSimulationMode]?.()
    return result !== undefined ? result : '#000000'
  }

  simulateColorBlindRgb = (color: Channel): Channel => {
    const actions: {
      [action: string]: () => void
    } = {
      NONE: () => chroma(color).rgb(),
      PROTANOMALY: () =>
        applyColorMatrix(color, colorBlindMatrices.PROTANOMALY),
      PROTANOPIA: () => applyColorMatrix(color, colorBlindMatrices.PROTANOPIA),
      DEUTERANOMALY: () =>
        applyColorMatrix(color, colorBlindMatrices.DEUTERANOMALY),
      DEUTERANOPIA: () =>
        applyColorMatrix(color, colorBlindMatrices.DEUTERANOPIA),
      TRITANOMALY: () =>
        applyColorMatrix(color, colorBlindMatrices.TRITANOMALY),
      TRITANOPIA: () => applyColorMatrix(color, colorBlindMatrices.TRITANOPIA),
      ACHROMATOMALY: () =>
        applyColorMatrix(color, colorBlindMatrices.ACHROMATOMALY),
      ACHROMATOPSIA: () =>
        applyColorMatrix(color, colorBlindMatrices.ACHROMATOPSIA),
    }

    const result = actions[this.visionSimulationMode]?.()
    return result !== undefined ? result : [0, 0, 0]
  }

  mixColorsRgb = (
    colorA: ChannelWithAlpha,
    colorB: ChannelWithAlpha
  ): Channel => {
    const [r1, g1, b1, a1] = colorA
    const [r2, g2, b2, a2] = colorB

    if (a1 === 1) return [r1, g1, b1]
    if (a1 === 0) return [r2, g2, b2]

    const alpha = a1 + a2 * (1 - a1)
    const r = Math.min(
      255,
      Math.max(0, Math.round((r1 * a1 + r2 * a2 * (1 - a1)) / alpha))
    )
    const g = Math.min(
      255,
      Math.max(0, Math.round((g1 * a1 + g2 * a2 * (1 - a1)) / alpha))
    )
    const b = Math.min(
      255,
      Math.max(0, Math.round((b1 * a1 + b2 * a2 * (1 - a1)) / alpha))
    )

    return this.simulateColorBlindRgb([r, g, b])
  }

  mixColorsHex = (colorA: HexModel, colorB: HexModel): HexModel => {
    const hexRegex = /^#([0-9A-Fa-f]{3}){1,2}([0-9A-Fa-f]{2})?$/
    if (!hexRegex.test(colorA)) return colorA
    if (!hexRegex.test(colorB)) return colorB

    const rgbA = chroma(colorA).rgba()
    const rgbB = chroma(colorB).rgba()
    const mixed = this.mixColorsRgb(rgbA, rgbB)

    return chroma(mixed).hex()
  }
}

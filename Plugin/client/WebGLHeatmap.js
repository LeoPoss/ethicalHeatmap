/**
 * WebGLHeatmap - Additive heatmap with rounded rectangular heat zones
 * 
 * Features:
 * - Rounded rectangles matching BPMN task shapes
 * - Additive blending causes overlapping heat to flow together
 * - Zoom-based size scaling for density visualization
 * - Soft falloff for professional appearance
 */

export default class WebGLHeatmap {
    constructor(config) {
        this.container = config.container;
        this.canvas = document.createElement('canvas');
        this.canvas.style.cssText = 'width:100%;height:100%;position:absolute;top:0;left:0;';
        this.container.appendChild(this.canvas);

        const attrs = { alpha: true, antialias: true, depth: false, premultipliedAlpha: false };
        this.gl = this.canvas.getContext('webgl', attrs) || this.canvas.getContext('experimental-webgl', attrs);

        if (!this.gl) {
            throw new Error('WebGL not supported');
        }

        // Configuration
        this.config = {
            gradient: config.gradient || {
                0.0: 'rgba(0, 100, 255, 0)',
                0.2: 'rgba(0, 150, 255, 0.4)',
                0.4: 'rgba(0, 255, 200, 0.6)',
                0.5: 'rgba(100, 255, 50, 0.7)',
                0.7: 'rgba(255, 200, 0, 0.85)',
                0.85: 'rgba(255, 100, 0, 0.9)',
                1.0: 'rgba(255, 50, 50, 1.0)'
            },
            maxOpacity: config.maxOpacity ?? 0.8,
            minOpacity: config.minOpacity ?? 0,
            blur: config.blur ?? 0.25,
            paddingX: config.paddingX ?? 5,  // Extra width beyond task bounds
            paddingY: config.paddingY ?? 5,  // Extra height beyond task bounds
            baseCornerRadius: config.cornerRadius ?? 10,  // Base corner radius (scales with zoom)
            glowSize: config.glowSize ?? 35
        };

        this.dataPoints = [];
        this.maxVal = 10;
        this.minVal = 0;
        this.zoomScale = 1.0;

        this._setupGL();
        this.setGradient(this.config.gradient);
    }

    /**
     * Set heatmap data points
     * @param {Object} dataObj - { data: [{x, y, width, height, value}], max, min, zoomScale? }
     */
    setData(dataObj) {
        this.dataPoints = dataObj.data || [];
        this.maxVal = dataObj.max || 10;
        this.minVal = dataObj.min || 0;
        this.zoomScale = dataObj.zoomScale || 1.0;

        this._updateBuffers();
        this.draw();
    }

    setDimensions(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.gl.viewport(0, 0, width, height);
        this._initFramebuffers(width, height);
        this.draw();
    }

    setGradient(gradientConfig) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 1;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 256, 0);

        for (const stop in gradientConfig) {
            grad.addColorStop(Number(stop), gradientConfig[stop]);
        }

        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 256, 1);

        const data = ctx.getImageData(0, 0, 256, 1).data;
        this.gradientData = new Uint8Array(data);

        if (this.gradientTexture) {
            const gl = this.gl;
            gl.bindTexture(gl.TEXTURE_2D, this.gradientTexture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.gradientData);
        }
    }

    _setupGL() {
        const gl = this.gl;
        gl.enable(gl.BLEND);

        // Rounded rectangle heat shader - renders soft rounded rects
        const vsHeat = `
      attribute vec2 a_vertex;      // 0-1 quad vertex
      attribute vec4 a_rect;        // x, y, width, height (screen coords)
      attribute float a_intensity;
      attribute float a_glow;
      attribute float a_cornerRadius;
      
      uniform vec2 u_resolution;
      
      varying vec2 v_localPos;
      varying vec2 v_rectSize;
      varying float v_intensity;
      varying float v_glow;
      varying float v_cornerRadius;
      
      void main() {
        // Expand rect by glow amount
        vec2 expandedSize = a_rect.zw + a_glow * 2.0;
        vec2 expandedPos = a_rect.xy - a_glow;
        
        // Calculate screen position
        vec2 screenPos = expandedPos + a_vertex * expandedSize;
        
        // Convert to clip space
        vec2 clipSpace = (screenPos / u_resolution) * 2.0 - 1.0;
        gl_Position = vec4(clipSpace * vec2(1, -1), 0, 1);
        
        // Pass local position (0 to expandedSize)
        v_localPos = a_vertex * expandedSize;
        v_rectSize = a_rect.zw;
        v_intensity = a_intensity;
        v_glow = a_glow;
        v_cornerRadius = a_cornerRadius;
      }
    `;

        const fsHeat = `
      precision mediump float;
      
      varying vec2 v_localPos;
      varying vec2 v_rectSize;
      varying float v_intensity;
      varying float v_glow;
      varying float v_cornerRadius;
      
      uniform float u_max;
      
      // Signed distance function for rounded rectangle
      float sdRoundedRect(vec2 p, vec2 size, float radius) {
        vec2 q = abs(p) - size + radius;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
      }
      
      void main() {
        // Center of the rect in local coords (accounting for glow padding)
        vec2 center = vec2(v_glow) + v_rectSize * 0.5;
        vec2 halfSize = v_rectSize * 0.5;
        
        // Distance from edge of rounded rect
        float dist = sdRoundedRect(v_localPos - center, halfSize, v_cornerRadius);
        
        // Create smooth falloff
        float inside = 1.0 - smoothstep(-2.0, 0.0, dist);
        float glow = 1.0 - smoothstep(0.0, v_glow, dist);
        
        // Combine: full intensity inside, fading glow outside
        float alpha = inside + glow * 0.6 * (1.0 - inside);
        
        // Apply Gaussian-like curve for softer appearance
        alpha = alpha * alpha * (3.0 - 2.0 * alpha);
        
        if (alpha < 0.01) discard;
        
        float normalizedIntensity = v_intensity / u_max;
        
        // Output intensity to red channel for accumulation
        gl_FragColor = vec4(alpha * normalizedIntensity, 0.0, 0.0, alpha * 0.5);
      }
    `;

        // Colorization shader
        const vsColor = `
      attribute vec2 a_position;
      varying vec2 v_texCoord;
      
      void main() {
        gl_Position = vec4(a_position, 0, 1);
        v_texCoord = (a_position + 1.0) * 0.5;
      }
    `;

        const fsColor = `
      precision mediump float;
      
      uniform sampler2D u_heatMap;
      uniform sampler2D u_gradientMap;
      uniform float u_opacity;
      uniform float u_intensityScale;
      
      varying vec2 v_texCoord;
      
      void main() {
        vec4 heat = texture2D(u_heatMap, v_texCoord);
        float intensity = heat.r * u_intensityScale;
        
        // Non-linear curve for better visual distinction
        intensity = pow(clamp(intensity, 0.0, 1.0), 0.65);
        
        if (intensity < 0.01) discard;
        
        vec4 color = texture2D(u_gradientMap, vec2(intensity, 0.5));
        float alpha = color.a * u_opacity * smoothstep(0.0, 0.12, intensity);
        
        gl_FragColor = vec4(color.rgb, alpha);
      }
    `;

        this.programHeat = this._createProgram(gl, vsHeat, fsHeat);
        this.programColor = this._createProgram(gl, vsColor, fsColor);

        // Buffers
        this.heatBuffer = gl.createBuffer();

        this.quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            -1, -1, 1, -1, -1, 1,
            -1, 1, 1, -1, 1, 1
        ]), gl.STATIC_DRAW);

        // Gradient texture
        this.gradientTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.gradientTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    _initFramebuffers(width, height) {
        const gl = this.gl;

        if (this.heatTexture) gl.deleteTexture(this.heatTexture);
        this.heatTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.heatTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

        if (this.fbo) gl.deleteFramebuffer(this.fbo);
        this.fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.heatTexture, 0);

        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            console.warn('Heatmap FBO incomplete');
        }

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    _updateBuffers() {
        if (!this.dataPoints.length) return;

        const gl = this.gl;

        // Zoom-based glow scaling - larger glow when zoomed out
        const glowMultiplier = Math.max(0.8, Math.min(2.5, 1.0 / Math.pow(this.zoomScale, 0.4)));
        const baseGlow = this.config.glowSize * glowMultiplier;

        // Corner radius scales with zoom to match BPMN task roundness
        const cornerRadius = this.config.baseCornerRadius * this.zoomScale;

        // Each rect needs 6 vertices (2 triangles)
        // Per vertex: vertex(2) + rect(4) + intensity(1) + glow(1) + cornerRadius(1) = 9 floats
        const floatsPerVertex = 9;
        const verticesPerRect = 6;
        const data = new Float32Array(this.dataPoints.length * verticesPerRect * floatsPerVertex);

        let offset = 0;
        const vertices = [
            [0, 0], [1, 0], [0, 1],
            [0, 1], [1, 0], [1, 1]
        ];

        for (const point of this.dataPoints) {
            const { x, y, width, height, value } = point;

            // Add padding to make heat zones larger than tasks
            const padX = this.config.paddingX * this.zoomScale;
            const padY = this.config.paddingY * this.zoomScale;
            const rectX = x - padX / 2;
            const rectY = y - padY / 2;
            const rectW = (width || 100) + padX;
            const rectH = (height || 80) + padY;

            for (const [vx, vy] of vertices) {
                data[offset++] = vx;          // vertex x
                data[offset++] = vy;          // vertex y
                data[offset++] = rectX;       // rect x
                data[offset++] = rectY;       // rect y
                data[offset++] = rectW;       // rect width
                data[offset++] = rectH;       // rect height
                data[offset++] = value;       // intensity
                data[offset++] = baseGlow;    // glow size
                data[offset++] = cornerRadius; // corner radius
            }
        }

        gl.bindBuffer(gl.ARRAY_BUFFER, this.heatBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);

        this._vertexCount = this.dataPoints.length * verticesPerRect;
    }

    draw() {
        if (!this.dataPoints || !this.dataPoints.length) {
            const gl = this.gl;
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            return;
        }

        const gl = this.gl;
        const width = this.canvas.width;
        const height = this.canvas.height;

        // ========================================
        // PASS 1: Accumulate heat to FBO
        // ========================================
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.useProgram(this.programHeat);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE);

        // Uniforms
        gl.uniform2f(gl.getUniformLocation(this.programHeat, 'u_resolution'), width, height);
        gl.uniform1f(gl.getUniformLocation(this.programHeat, 'u_max'), this.maxVal);

        // Bind buffer and attributes
        gl.bindBuffer(gl.ARRAY_BUFFER, this.heatBuffer);
        const stride = 9 * 4; // 9 floats * 4 bytes

        const locVertex = gl.getAttribLocation(this.programHeat, 'a_vertex');
        const locRect = gl.getAttribLocation(this.programHeat, 'a_rect');
        const locIntensity = gl.getAttribLocation(this.programHeat, 'a_intensity');
        const locGlow = gl.getAttribLocation(this.programHeat, 'a_glow');
        const locCornerRadius = gl.getAttribLocation(this.programHeat, 'a_cornerRadius');

        gl.enableVertexAttribArray(locVertex);
        gl.vertexAttribPointer(locVertex, 2, gl.FLOAT, false, stride, 0);

        gl.enableVertexAttribArray(locRect);
        gl.vertexAttribPointer(locRect, 4, gl.FLOAT, false, stride, 8);

        gl.enableVertexAttribArray(locIntensity);
        gl.vertexAttribPointer(locIntensity, 1, gl.FLOAT, false, stride, 24);

        gl.enableVertexAttribArray(locGlow);
        gl.vertexAttribPointer(locGlow, 1, gl.FLOAT, false, stride, 28);

        gl.enableVertexAttribArray(locCornerRadius);
        gl.vertexAttribPointer(locCornerRadius, 1, gl.FLOAT, false, stride, 32);

        gl.drawArrays(gl.TRIANGLES, 0, this._vertexCount);

        // ========================================
        // PASS 2: Colorize to screen
        // ========================================
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.useProgram(this.programColor);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

        // Bind quad
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        const locQuad = gl.getAttribLocation(this.programColor, 'a_position');
        gl.enableVertexAttribArray(locQuad);
        gl.vertexAttribPointer(locQuad, 2, gl.FLOAT, false, 0, 0);

        // Bind textures
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.heatTexture);
        gl.uniform1i(gl.getUniformLocation(this.programColor, 'u_heatMap'), 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.gradientTexture);
        gl.uniform1i(gl.getUniformLocation(this.programColor, 'u_gradientMap'), 1);

        const intensityScale = Math.max(1.0, 1.3 / Math.sqrt(this.zoomScale));
        gl.uniform1f(gl.getUniformLocation(this.programColor, 'u_opacity'), this.config.maxOpacity);
        gl.uniform1f(gl.getUniformLocation(this.programColor, 'u_intensityScale'), intensityScale);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    _createProgram(gl, vsSource, fsSource) {
        const vs = this._compileShader(gl, gl.VERTEX_SHADER, vsSource);
        const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            throw new Error('Program link error: ' + gl.getProgramInfoLog(program));
        }
        return program;
    }

    _compileShader(gl, type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            throw new Error('Shader compile error: ' + gl.getShaderInfoLog(shader));
        }
        return shader;
    }
}

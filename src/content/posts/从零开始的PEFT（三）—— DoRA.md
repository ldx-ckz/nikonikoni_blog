---
title: 从零开始的PEFT（三）—— DoRA
image: /assets/post-card/post-card-44-v20261213.jpg
cardImagePosition: center 20%
published: 2026-12-19
description: 从 LoRA 的学习局限性出发，探究 DoRA 如何通过权重的幅度与方向解耦，提升低秩的表达能力与优化效率。
tags:
  - Fine-tuning
  - DoRA
category: LLM
section: notes
author: nikonikoni
draft: false
---

# 从零开始的PEFT（三）—— DoRA

## 1. LoRA 的局限性

LoRA 基于权重更新矩阵具有较低内在秩的假设，将微调后的权重表示为：

$$
W'=W_0+\Delta W=W_0+BA
$$

其中，$W_0\in\mathbb R^{d\times k}$ 为冻结的预训练权重，$B\in\mathbb R^{d\times r}$、$A\in\mathbb R^{r\times k}$ 为可训练参数。

由于 $r\ll\min(d,k)$，有

$$
\operatorname{rank}(\Delta W)=\operatorname{rank}(BA)\le r
$$

这限制了 LoRA 的表达能力。然而，LoRA 与全量微调（FT）的差异是否仅仅来自低秩约束？我们从权重的优化方向入手，进一步分析二者的学习模式。

### 1.1 权重分解

借鉴 Weight Normalization 的思想，对于权重矩阵

$$
W=[w_1,w_2,\ldots,w_k]\in\mathbb R^{d\times k}
$$

将每个非零列向量分解为幅度和方向：

$$
w_n=m_n\frac{v_n}{\|v_n\|_2}
$$

因此，整个权重矩阵可以表示为：

$$
W=m\odot\frac{V}{\|V\|_c}
=\|W\|_c\odot\frac{W}{\|W\|_c}
$$

其中，$m\in\mathbb R^{1\times k}$ 为幅度向量，$V\in\mathbb R^{d\times k}$ 为方向参数矩阵，$\odot$ 表示广播后的逐元素乘法，$\|\cdot\|_c$ 表示沿矩阵的每一列计算 L2 范数。归一化后的方向矩阵每一列均为单位向量。

通过这种重新参数化，可以分别衡量微调过程中权重的幅度变化和方向变化。

### 1.2 幅度差异与方向差异

设 $W_{\mathrm{FT}}^t$ 为第 $t$ 个训练阶段全量微调后的权重。

**幅度差异**定义为：
$$
\Delta M_{\mathrm{FT}}^t
=\frac{1}{k}\sum_{n=1}^k
\left|m_{\mathrm{FT}}^{n,t}-m_0^n\right|
$$

其中，$m_{\mathrm{FT}}^{n,t}$ 和 $m_0^n$ 分别表示微调后和微调前第 $n$ 列权重的幅度。

**方向差异**定义为：
$$
\Delta D_{\mathrm{FT}}^t
=\frac{1}{k}\sum_{n=1}^k
\left(1-\cos(v_{\mathrm{FT}}^{n,t},w_0^n)\right)
$$

其中，$v_{\mathrm{FT}}^{n,t}$ 和 $w_0^n$ 分别为微调后的方向参数与预训练权重的第 $n$ 列。

同理，也可以对合并后的 LoRA 权重计算 $\Delta M_{\mathrm{LoRA}}^t$ 和 $\Delta D_{\mathrm{LoRA}}^t$。

### 1.3 学习模式的差异

DoRA 原论文以 VL-BART 为研究对象，对不同层、不同训练阶段的 Query 和 Value 权重矩阵进行分解分析。在 Query 权重的实验中：

- FT：$\Delta M$ 与 $\Delta D$ 呈负相关，相关系数为 $-0.62$；
- LoRA：$\Delta M$ 与 $\Delta D$ 呈正相关，相关系数为 $0.83$。

FT 能够在方向变化较小的情况下显著调整幅度，反之亦然；而 LoRA 的幅度与方向变化往往同步增减。

因此，我们设想，是否可以**将两种学习任务分离，使低秩参数专注于方向更新，并使用独立参数学习幅度呢？**这就是DoRA的核心思想。

## 2. DoRA 的训练机制

### 2.1 幅度与方向的学习

首先，将预训练权重分解为：

$$
W_0=m_0\odot\frac{V_0}{\|V_0\|_c},
\qquad m_0=\|W_0\|_c,\quad V_0=W_0
$$

由于直接优化方向矩阵 $V_0$ 仍然需要大量参数，DoRA 将其冻结，并利用低秩矩阵表示方向增量 $\Delta V=BA$：

$$
\boxed{
W'=m\odot\frac{V_0+\Delta V}{\|V_0+\Delta V\|_c}
=m\odot\frac{W_0+BA}{\|W_0+BA\|_c}
}
$$

其中，$m,B,A$ 均为可训练参数。初始化时令 $m=m_0$，$A$ 随机初始化，$B=0$，从而保证微调开始前 $W'=W_0$。

考察 $W'$ 的第 $n$ 个列向量，其中 $a_n$ 为 $A$ 的第 $n$ 列：

$$
w_n'=m_n\frac{w_{0,n}+Ba_n}{\|w_{0,n}+Ba_n\|_2}
$$

当 $m_n>0$ 时，

$$
\|w_n'\|_2=m_n,\qquad
\frac{w_n'}{\|w_n'\|_2}
=\frac{w_{0,n}+Ba_n}{\|w_{0,n}+Ba_n\|_2}
$$

由此可见，**幅度学习通过改变 $m_n$ 实现，方向学习通过改变 $Ba_n$ 实现。**

### 2.2 表达能力分析

定义对角矩阵：

$$
S=\operatorname{diag}\left(\frac{m}{\|W_0+BA\|_c}\right)
$$

则

$$
W'=(W_0+BA)S
$$

因此，DoRA 的实际权重更新矩阵为：

$$
\boxed{
\Delta W_{\mathrm{DoRA}}
=W'-W_0=W_0(S-I)+BAS
}
$$

虽然 $\operatorname{rank}(BAS)\le r$，但 $W_0(S-I)$ 的秩不一定小于等于 $r$，因此 DoRA 的最终权重更新矩阵的秩也不一定受 $r$ 限制，从而缓解其低秩的表达能力受限问题。

## 3. DoRA 的梯度分析

### 3.1 梯度推导

为简化推导，考虑单个权重列向量。令 $v'=v_0+\Delta v$，并记

$$
w'=m\frac{v'}{\|v'\|_2}=mu,
\qquad
u=\frac{v'}{\|v'\|_2},
\qquad
g=\nabla_{w'}\mathcal L
$$

**（1）幅度梯度**

根据链式法则：

$$
\begin{aligned}
\nabla_m\mathcal L
&=\left(\frac{\partial w'}{\partial m}\right)^\top
\nabla_{w'}\mathcal L\\
&=\frac{v'^\top g}{\|v'\|_2}\\
&=\boxed{u^\top g}
\end{aligned}
$$

即幅度梯度为 $g$ 在单位方向向量 $u$ 上的投影。

**（2）方向梯度**

首先对单位方向向量求微分：

$$
\mathrm d\left(\frac{v'}{\|v'\|_2}\right)
=\frac{\mathrm dv'}{\|v'\|_2}
-\frac{v'v'^\top\mathrm dv'}{\|v'\|_2^3}
$$

因此，固定 $m$ 时的 Jacobian 矩阵为：

$$
\frac{\partial w'}{\partial v'}
=\frac{m}{\|v'\|_2}
\left(I-\frac{v'v'^\top}{\|v'\|_2^2}\right)
$$

由于该矩阵是对称的，根据链式法则有：

$$
\begin{aligned}
\nabla_{v'}\mathcal L
&=\frac{m}{\|v'\|_2}
\left(I-\frac{v'v'^\top}{\|v'\|_2^2}\right)g\\
&=\boxed{
\frac{m}{\|v'\|_2}(I-uu^\top)g
}
\end{aligned}
$$



原始权重梯度可以正交分解为：
$$
g=\underbrace{uu^\top g}_{g_{\parallel}}
+\underbrace{(I-uu^\top)g}_{g_{\perp}}
$$

其中，$g_{\parallel}$ 平行于当前权重方向，$g_{\perp}$ 垂直于当前权重方向。所以，DoRA 的幅度梯度取平行分量的标量投影，而对垂直分量进行缩放就可以得到方向梯度。这可以减弱梯度方差的不均衡，进而有利于优化。

### 3.3 幅度与方向负相关

假设存在两个权重更新场景 $S_1$ 和 $S_2$，满足：

$$
\|\Delta w_{S_1}\|_2=\|\Delta w_{S_2}\|_2,
\qquad
\Delta D_{S_1}<\Delta D_{S_2}
$$

在小幅更新的条件下，$S_1$ 具有较小的方向变化，因此其更新向量的径向分量更大。假设两个场景采用相同学习率的普通梯度下降，即 $\Delta w=-\eta g$，则：

$$
\|g_{S_1}\|_2=\|g_{S_2}\|_2,
\qquad
|\cos(g_{S_1},w')|>|\cos(g_{S_2},w')|
$$

又由于初始化时 $w'=v'=w_0$，余弦相似度满足：

$$
\cos(g,w')=\cos(g,v')
$$

将幅度梯度进一步改写：

$$
\begin{aligned}
\nabla_m\mathcal L
&=\frac{v'^\top g}{\|v'\|_2}\\
&=\frac{v'^\top g}{\|v'\|_2\|g\|_2}\cdot\|g\|_2\\
&=\|g\|_2\cos(g,v')
\end{aligned}
$$

因此：

$$
\|g_{S_1}\|_2|\cos(g_{S_1},v')|
>
\|g_{S_2}\|_2|\cos(g_{S_2},v')|
$$

即

$$
\boxed{
|\nabla_m^{S_1}\mathcal L|
>|\nabla_m^{S_2}\mathcal L|
}
$$

因此，方向变化较小的场景具有较大的幅度梯度；反之，较大的方向变化对应较小的幅度梯度。

## 4. 训练开销的降低

对于 LoRA，由于 $W'=W_0+\Delta W=W_0+BA$，有

$$
\nabla_{W'}\mathcal L=\nabla_{\Delta W}\mathcal L
$$

而对于 DoRA，

$$
W'=m\odot\frac{V'}{\|V'\|_c},
\qquad V'=W_0+BA
$$

考察单个权重列向量，其方向梯度可以展开为：

$$
\nabla_{v'}\mathcal L
=\underbrace{
\frac{m}{\|v'\|_2}\nabla_{w'}\mathcal L
}_{\text{分子梯度路径}}
-\underbrace{
\frac{mv'v'^\top}{\|v'\|_2^3}\nabla_{w'}\mathcal L
}_{\text{分母梯度路径}}
$$

所以其反向传播需要考虑两条梯度路径，而且需要保留额外的中间结果，从而增加训练显存开销。

为降低开销，我们令：

$$
C=\operatorname{sg}(\|V'\|_c)
$$

其中，$\operatorname{sg}$ 表示停止梯度传播。

因此，

$$
W'=m\odot\frac{V'}{C}
\quad\Longrightarrow\quad
\boxed{
\widetilde{\nabla}_{V'}\mathcal L
=\frac{m}{C}\odot\nabla_{W'}\mathcal L
}
$$

从而降低了显存开销。

## 参考文献

1. Liu et al. (2024). [DoRA: Weight-Decomposed Low-Rank Adaptation](https://arxiv.org/abs/2402.09353). ICML 2024.
2. Hu et al. (2022). [LoRA: Low-Rank Adaptation of Large Language Models](https://arxiv.org/abs/2106.09685). ICLR 2022.
3. Salimans, T., & Kingma, D. P. (2016). [Weight Normalization: A Simple Reparameterization to Accelerate Training of Deep Neural Networks](https://arxiv.org/abs/1602.07868). NeurIPS 2016.
4. Sung, Y.-L., Cho, J., & Bansal, M. (2022). [VL-Adapter: Parameter-Efficient Transfer Learning for Vision-and-Language Tasks](https://arxiv.org/abs/2112.06825). CVPR 2022.

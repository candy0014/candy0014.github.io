---
title: "P18117 [NOIP2026] 青鸟 / bird 题解"
date: 2026-11-29
categories: [ 题解 ]
tags: [ 动态规划 ]
---

> 记考场上最后 $10$ 分钟会的做法，但都无法挽回了。

> [洛谷传送门](https://www.luogu.com.cn/problem/P18117)

## 题意

给定长为 $n\le 5000$ ，值域 $[0,n]$ 的数组 $a_i$，求经过任意次如下操作可以得到的不同数组 $b$ 的 $p^{\sum b}$ 之和。

操作为：任选 $1\le l\le x\le r\le n$，将区间 $[l,r]$ 赋值为 $x$。

## 思路

考虑判定，显然有时光倒流，依次将每个数变成通配符 `?`，最后没变成 `?` 的要和 $a$ 数组相同。

注意到可以将一次 $(l,x,r)$ 的操作变为一系列的 $(l,x,r),(l,x,r-1),\ldots,(l,x,x),(l+1,x,x),\ldots,(x,x,x)$，此时进行时光倒流，相当于每次选择一个连续 `?` 段 $[L,R]$ 向左或右拓展，要求对应的 $b_{L-1}/b_{R+1} \in [L,R]$。改写一下条件，相当于：任意时刻，若 $(i,b_i]/[b_i,i)$ （前者满足 $b_i\ge i$，后者满足 $b_i<i$）全是 `?`，可以将 $i$ 也变成 `?`。

设将 $[L,R]$ 全变成 `?` 的填 $b$ 方案的权值和为 $dp_{L,R}$，这个过程根本没用到 $a$，而且区间长度 $R-L+1$ 相同的填数方案相同，权值和相当于乘一个固定系数 $p^{(R-L+1)(L-1)}$，故只需记 $dp_{len}$ 表示将 $[1,len]$ 全变成 `?` 的方案的权值和即可。

转移分为 $3$ 种，优先级前大后小：

1. 两段分别成立的 `?` 段合成一整段；
2. 左侧加入一个 `?`；
3. 右侧加入一个 `?`。

记 $dp1/dp2/dp3_{len}$ 分别表示最后一次转移为对应种类的权值和，考虑转移：

- $dp1$ 的转移显然；
- $dp2$ 需要满足不能被 $dp1$ 转移，枚举 $[2,len]$ 在不断应用转移 1 分解成小区间的最右区间 $[x,len]$，则 $b_1\in [x,len]$，$[x,len]$ 不能使用转移 1 转移；
- $dp3$ 与 $dp2$ 类似，枚举分解成小区间的最左区间 $[1,x]$，则 $b_{len} \in [1,x]$，$[1,x]$ 不能使用转移 1 转移，且若 $b_{len}\not=1$，$[1,x]$ 不能使用转移 2 转移（否则现在就可以使用转移 2）。

于是可以 $O(n^2)$ 计算出 $dp1/dp2/dp3$，其和即为 $dp$。

回到原问题，即有些位置没变成 `?`，则那些位置的 $b_i=a_i$，且 $(i,a_i]/[a_i,i)$ 中不全是 `?`。设 $f_i$ 表示考虑了 $i\sim n$，且位置 $i$ 不为 `?`。答案即为 $f_0$。转移显然，直接枚举 $i+1$ 开始的 `?` 的长度并判断能否转移即可。

## 代码

```cpp
#include <bits/stdc++.h>
using namespace std;
typedef long long ll;
const int mod=1e9+7;
int n,p,a[5005],pw[25000005],sum[25000005];
int dp1[5005],dp2[5005],dp3[5005];
void add(int &u,ll v){u=(u+v)%mod;}
int calc(int l,int r){return (sum[r]-sum[l-1]+mod)%mod;}
int f[5005];
void solve(){
	cin>>n>>p;
	pw[0]=sum[0]=1;
	for(int i=1;i<=n*n;i++) pw[i]=1ll*pw[i-1]*p%mod,sum[i]=(sum[i-1]+pw[i])%mod;
	for(int i=1;i<=n;i++) cin>>a[i];
	dp2[0]=1,dp2[1]=p;
	for(int len=2;len<=n;len++){
		dp1[len]=dp2[len]=dp3[len]=0;
		for(int i=1;i<len;i++){
			add(dp1[len],1ll*(dp2[i]+dp3[i])*(1ll*dp1[len-i]+dp2[len-i]+dp3[len-i])%mod*pw[(len-i)*i]);
		}
		for(int i=1;i<len;i++){
			int t1=(1ll*dp1[len-i-1]+dp2[len-i-1]+dp3[len-i-1])*pw[len-i-1]%mod;
			int t2=1ll*(dp2[i]+dp3[i])%mod*pw[i*(len-i)]%mod*calc(len-i+1,len)%mod;
			add(dp2[len],1ll*t1*t2);
		}
		for(int i=1;i<len;i++){
			int t1=(1ll*dp1[len-i-1]+dp2[len-i-1]+dp3[len-i-1])*pw[i*(len-i-1)]%mod;
			int t2=(1ll*dp2[i]*p+1ll*dp3[i]*calc(1,i))%mod;
			add(dp3[len],1ll*t1*t2);
		}
	}
	for(int i=0;i<=n;i++) f[i]=0;
	for(int i=n;i>=0;i--) if(a[i]!=i||i==0){
		for(int j=i;j<=n;j++){
			if(a[i]>i&&a[i]<=j) break;
			int t=(1ll*dp1[j-i]+dp2[j-i]+dp3[j-i])*pw[(j-i)*i]%mod*pw[a[i]]%mod;
			if(j==n){add(f[i],t);continue;}
			if(a[j+1]<j+1&&a[j+1]>i) continue;
			add(f[i],1ll*f[j+1]*t);
		}
	}
	cout<<f[0]<<"\n";
}
int main(){
	// freopen("bird.in","r",stdin);
	// freopen("bird.out","w",stdout);
	ios::sync_with_stdio(0),cin.tie(0),cout.tie(0);
	int ID,Ca;cin>>ID>>Ca;while(Ca--)solve();
	return 0;
}
```